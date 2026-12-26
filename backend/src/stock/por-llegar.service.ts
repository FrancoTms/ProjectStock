import { Injectable } from '@nestjs/common';
import { Prisma, type UnidadMedida } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { coincide, enCategoria, POR_PAGINA } from '../productos/busqueda.js';
import type { FiltrosDeListadoDto } from '../productos/dto/filtros-de-listado.dto.js';
import { AccesoSucursalesService } from '../sucursales/acceso-sucursales.service.js';
import {
  COLUMNAS_EN_CAMINO,
  DESDE_EN_CAMINO,
  type EnCamino,
  enCaminoA,
  estaAtrasada,
  hoyDe,
  ORDEN_EN_CAMINO,
} from './por-llegar.js';

type Fila = Omit<EnCamino, 'atrasada'> & {
  nombre: string;
  variante: string | null;
  sku: string;
  unidadMedida: UnidadMedida;
};

// Productos por llegar (HU-02-41): una fila por cada producto de cada entrega.
@Injectable()
export class PorLlegarService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly acceso: AccesoSucursalesService,
  ) {}

  // A la sucursal elegida arriba o, con "todas", a cada una. También los que se
  // desactivaron en el camino: igual hay que recibirlos.
  async listar(
    negocioId: string,
    usuarioId: string,
    { buscar, categoria, pagina: pedida }: FiltrosDeListadoDto,
  ) {
    const db = this.prisma.deEmpresa(negocioId);
    const donde = [
      enCaminoA(negocioId, await this.acceso.paraConsultar(usuarioId)),
    ];
    if (categoria) donde.push(enCategoria(negocioId, categoria));
    if (buscar) {
      // Por el SKU del producto que las agrupa aparecen todas sus variantes.
      donde.push(
        Prisma.sql`((${coincide(buscar, 'v')}) OR (${coincide(buscar, 'p')}))`,
      );
    }
    const desdeEntregas = Prisma.sql`${DESDE_EN_CAMINO}
      JOIN productos v ON v.id = i.producto_id
      JOIN productos p ON p.id = COALESCE(v.producto_padre_id, v.id)
      WHERE ${Prisma.join(donde, ' AND ')}`;

    const hoy = await hoyDe(db);
    const [conteo] = await db.$queryRaw<
      { cuantas: bigint; atrasadas: bigint }[]
    >(Prisma.sql`
      SELECT COUNT(*) AS cuantas,
        COUNT(IF(t.fecha_estimada < ${hoy}, 1, NULL)) AS atrasadas
      ${desdeEntregas}`);
    const total = Number(conteo.cuantas);
    const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
    // Si quedaron menos páginas que la pedida, se muestra la última.
    const pagina = Math.min(pedida ?? 1, paginas);
    const filas = total
      ? await db.$queryRaw<Fila[]>(Prisma.sql`
          SELECT p.id AS productoId, v.nombre, v.variante, v.sku,
            v.unidad_medida AS unidadMedida, ${COLUMNAS_EN_CAMINO}
          ${desdeEntregas}
          ORDER BY ${ORDEN_EN_CAMINO}, v.nombre, v.orden_variante, v.id
          LIMIT ${POR_PAGINA} OFFSET ${(pagina - 1) * POR_PAGINA}`)
      : [];
    return {
      entregas: filas.map(
        ({ productoId, nombre, variante, sku, unidadMedida, ...entrega }) => ({
          ...entrega,
          atrasada: estaAtrasada(entrega.fechaEstimada, hoy),
          // El id es el que se abre: en una variante, el del que la agrupa.
          producto: { id: productoId, nombre, variante, sku, unidadMedida },
        }),
      ),
      total,
      atrasadas: Number(conteo.atrasadas),
      pagina,
      paginas,
    };
  }
}
