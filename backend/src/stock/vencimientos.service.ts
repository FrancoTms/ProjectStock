import { Injectable } from '@nestjs/common';
import { Prisma, type UnidadMedida } from '../generated/prisma/client.js';
import { PermisosService } from '../permisos/permisos.service.js';
import { diasEntre, fechaLocal, sumarDias } from '../planes/vencimiento.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { coincide, enCategoria, POR_PAGINA } from '../productos/busqueda.js';
import { AccesoSucursalesService } from '../sucursales/acceso-sucursales.service.js';
import type {
  EstadoVencimiento,
  FiltrosVencimientosDto,
} from './dto/vencimientos.dto.js';

type Fila = {
  id: string;
  codigo: string;
  vencimiento: string;
  cantidad: Prisma.Decimal;
  // null = el producto no tiene costo cargado.
  valor: Prisma.Decimal | null;
  // El que se mueve y el que se abre: en una variante, el que la agrupa.
  productoId: string;
  abreId: string;
  nombre: string;
  variante: string | null;
  sku: string;
  unidadMedida: UnidadMedida;
  sucursalId: string;
  sucursal: string;
};

type Grupo = {
  estado: EstadoVencimiento;
  lotes: bigint;
  valor: Prisma.Decimal | null;
  sinCosto: bigint;
};

// Lotes con stock que vencieron o vencen dentro de los días que eligió la empresa
// (HU-02-40). Sale de la fecha en cada consulta: no depende de que se haya avisado.
@Injectable()
export class VencimientosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly acceso: AccesoSucursalesService,
    private readonly permisos: PermisosService,
  ) {}

  // Los de la sucursal elegida arriba o, con "todas", los de cada una. El valor es al
  // último costo y solo para quien puede ver los costos.
  async listar(
    negocioId: string,
    usuarioId: string,
    { buscar, categoria, estado, pagina: pedida }: FiltrosVencimientosDto,
  ) {
    const db = this.prisma.deEmpresa(negocioId);
    const [{ sucursal, disponibles }, { permisos }, empresa] =
      await Promise.all([
        this.acceso.activa(usuarioId),
        this.permisos.delUsuario(usuarioId),
        db.negocio.findFirstOrThrow({
          select: { zonaHoraria: true, diasAvisoVencimiento: true },
        }),
      ]);
    const veCosto = permisos.includes('costos.ver');
    const dias = empresa.diasAvisoVencimiento;
    const hoy = fechaLocal(new Date(), empresa.zonaHoraria);
    const sucursales = sucursal ? [sucursal] : disponibles;

    const donde = [
      Prisma.sql`l.negocio_id = ${negocioId}`,
      // '' = en ninguna: todavía no le asignaron sucursales.
      Prisma.sql`l.sucursal_id IN (${Prisma.join(
        sucursales.length ? sucursales.map(({ id }) => id) : [''],
      )})`,
      Prisma.sql`l.cantidad > 0`,
      Prisma.sql`l.vencimiento <= ${sumarDias(hoy, dias)}`,
      Prisma.sql`v.activo = true`,
    ];
    if (categoria) donde.push(enCategoria(negocioId, categoria));
    if (buscar) {
      const patron = `%${buscar.replace(/[!%_]/g, '!$&')}%`;
      donde.push(
        Prisma.sql`((${coincide(buscar, 'v')}) OR (${coincide(buscar, 'p')})
          OR l.codigo LIKE ${patron} ESCAPE '!')`,
      );
    }
    const desde = Prisma.sql`
      FROM lotes l
      JOIN productos v ON v.id = l.producto_id
      JOIN productos p ON p.id = COALESCE(v.producto_padre_id, v.id)
      JOIN sucursales u ON u.id = l.sucursal_id
      WHERE ${Prisma.join(donde, ' AND ')}`;
    const valor = Prisma.sql`ROUND(l.cantidad * v.precio_costo, 2)`;

    // Los totales de los dos estados, aunque se filtre por uno.
    const grupos = await db.$queryRaw<Grupo[]>(Prisma.sql`
      SELECT g.estado, COUNT(*) AS lotes, SUM(g.valor) AS valor,
        COUNT(IF(g.valor IS NULL, 1, NULL)) AS sinCosto
      FROM (
        SELECT IF(l.vencimiento < ${hoy}, 'VENCIDO', 'POR_VENCER') AS estado,
          ${valor} AS valor
        ${desde}
      ) g
      GROUP BY g.estado`);
    const resumir = (cual: EstadoVencimiento) => {
      const grupo = grupos.find((g) => g.estado === cual);
      return {
        lotes: Number(grupo?.lotes ?? 0),
        ...(veCosto && {
          valor: grupo?.valor ?? new Prisma.Decimal(0),
          // Cuántos no suman porque el producto no tiene costo.
          sinCosto: Number(grupo?.sinCosto ?? 0),
        }),
      };
    };
    const vencidos = resumir('VENCIDO');
    const porVencer = resumir('POR_VENCER');
    const total =
      (estado === 'POR_VENCER' ? 0 : vencidos.lotes) +
      (estado === 'VENCIDO' ? 0 : porVencer.lotes);
    const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
    // Si quedaron menos páginas que la pedida, se muestra la última.
    const pagina = Math.min(pedida ?? 1, paginas);

    let delEstado = Prisma.empty;
    if (estado === 'VENCIDO') {
      delEstado = Prisma.sql`AND l.vencimiento < ${hoy}`;
    } else if (estado === 'POR_VENCER') {
      delEstado = Prisma.sql`AND l.vencimiento >= ${hoy}`;
    }
    const filas = total
      ? await db.$queryRaw<Fila[]>(Prisma.sql`
          SELECT l.id, l.codigo, l.cantidad, ${valor} AS valor,
            DATE_FORMAT(l.vencimiento, '%Y-%m-%d') AS vencimiento,
            v.id AS productoId, p.id AS abreId, v.nombre, v.variante, v.sku,
            v.unidad_medida AS unidadMedida,
            u.id AS sucursalId, u.nombre AS sucursal
          ${desde} ${delEstado}
          ORDER BY l.vencimiento, v.nombre, v.orden_variante, v.id, u.nombre, l.id
          LIMIT ${POR_PAGINA} OFFSET ${(pagina - 1) * POR_PAGINA}`)
      : [];
    return {
      lotes: filas.map(
        ({
          valor: aCosto,
          abreId,
          nombre,
          variante,
          sku,
          unidadMedida,
          ...lote
        }) => ({
          ...lote,
          // Los que faltan; negativo = ya venció.
          dias: diasEntre(hoy, lote.vencimiento),
          ...(veCosto && { valor: aCosto }),
          producto: { id: abreId, nombre, variante, sku, unidadMedida },
        }),
      ),
      vencidos,
      porVencer,
      // Con cuánta anticipación se muestran y se avisan.
      diasDeAviso: dias,
      total,
      pagina,
      paginas,
    };
  }
}
