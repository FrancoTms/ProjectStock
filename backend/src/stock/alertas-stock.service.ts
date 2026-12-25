import { Injectable } from '@nestjs/common';
import { Prisma, type UnidadMedida } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { coincide, enCategoria, POR_PAGINA } from '../productos/busqueda.js';
import type { FiltrosDeListadoDto } from '../productos/dto/filtros-de-listado.dto.js';
import { AccesoSucursalesService } from '../sucursales/acceso-sucursales.service.js';
import { type Nivel, nivelDe } from './niveles.js';

type Fila = {
  // El que se abre: en una variante, el que la agrupa.
  productoId: string;
  nombre: string;
  variante: string | null;
  sku: string;
  unidadMedida: UnidadMedida;
  sucursal: string;
  cantidad: Prisma.Decimal;
  minimo: Prisma.Decimal;
  nivel: Nivel;
  desde: Date;
};

// Alertas de stock mínimo activas (HU-02-36). Las abre y las resuelve
// revisarAlertas(), con cada movimiento.
@Injectable()
export class AlertasStockService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly acceso: AccesoSucursalesService,
  ) {}

  // Las de la sucursal elegida arriba o, con "todas", las de cada una. Primero lo que
  // se quedó sin stock y después lo más reciente.
  async listar(
    negocioId: string,
    usuarioId: string,
    { buscar, categoria, pagina: pedida }: FiltrosDeListadoDto,
  ) {
    const db = this.prisma.deEmpresa(negocioId);
    const { sucursal, disponibles } = await this.acceso.activa(usuarioId);
    const sucursales = sucursal ? [sucursal] : disponibles;
    const donde = [
      Prisma.sql`s.negocio_id = ${negocioId}`,
      // '' = en ninguna: todavía no le asignaron sucursales.
      Prisma.sql`s.sucursal_id IN (${Prisma.join(
        sucursales.length ? sucursales.map(({ id }) => id) : [''],
      )})`,
      Prisma.sql`s.alerta_desde IS NOT NULL`,
      Prisma.sql`v.activo = true`,
    ];
    if (categoria) donde.push(enCategoria(negocioId, categoria));
    if (buscar) {
      // Por el SKU del producto que las agrupa aparecen todas sus variantes.
      donde.push(
        Prisma.sql`((${coincide(buscar, 'v')}) OR (${coincide(buscar, 'p')}))`,
      );
    }
    const desdeAlertas = Prisma.sql`
      FROM stock s
      JOIN productos v ON v.id = s.producto_id
      JOIN productos p ON p.id = COALESCE(v.producto_padre_id, v.id)
      JOIN sucursales u ON u.id = s.sucursal_id
      WHERE ${Prisma.join(donde, ' AND ')}`;

    const [{ cuantas }] = await db.$queryRaw<{ cuantas: bigint }[]>(
      Prisma.sql`SELECT COUNT(*) AS cuantas ${desdeAlertas}`,
    );
    const total = Number(cuantas);
    const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
    // Si quedaron menos páginas que la pedida, se muestra la última.
    const pagina = Math.min(pedida ?? 1, paginas);
    const filas = total
      ? await db.$queryRaw<Fila[]>(Prisma.sql`
          SELECT p.id AS productoId, v.nombre, v.variante, v.sku,
            v.unidad_medida AS unidadMedida, u.nombre AS sucursal,
            s.cantidad, s.stock_minimo AS minimo,
            ${nivelDe(Prisma.sql`s.cantidad`, Prisma.sql`s.stock_minimo`)} AS nivel,
            s.alerta_desde AS desde
          ${desdeAlertas}
          ORDER BY s.cantidad <= 0 DESC, s.alerta_desde DESC, v.nombre,
            v.orden_variante, v.id, u.nombre
          LIMIT ${POR_PAGINA} OFFSET ${(pagina - 1) * POR_PAGINA}`)
      : [];
    return {
      alertas: filas.map(
        ({ productoId, nombre, variante, sku, unidadMedida, ...datos }) => ({
          ...datos,
          producto: { id: productoId, nombre, variante, sku, unidadMedida },
        }),
      ),
      total,
      pagina,
      paginas,
    };
  }
}
