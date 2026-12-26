import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { type Columna, crearExcel } from '../archivos/excel.js';
import {
  AUTOR_COMPARTIDO,
  nombreCompleto,
} from '../auditoria/registrar-actividad.js';
import {
  type MotivoMovimiento,
  Prisma,
  type TipoMovimiento,
  type UnidadMedida,
} from '../generated/prisma/client.js';
import { finDelDia, sumarDias } from '../planes/vencimiento.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { coincide, POR_PAGINA } from '../productos/busqueda.js';
import { ABREVIATURAS, textoCantidad } from '../productos/unidades.js';
import { conVariante } from '../productos/variantes.js';
import { AccesoSucursalesService } from '../sucursales/acceso-sucursales.service.js';
import { esManual } from './anulaciones.js';
import type { FiltrosHistorialDto } from './dto/filtros-historial.dto.js';
import { aLotes, LOTES_DE_MOVIMIENTO, textoDia } from './lotes.js';

// Más que esto no se arma en un pedido: se pide acotar las fechas.
const MAXIMO_EXCEL = 20_000;

const TANDA = 2000;

// Los mismos textos que frontend/src/lib/stock.ts.
export const TIPOS: Record<TipoMovimiento, string> = {
  CARGA_INICIAL: 'Carga inicial',
  AJUSTE: 'Ajuste',
  TRANSFERENCIA_SALIDA: 'Transferencia enviada',
  TRANSFERENCIA_ENTRADA: 'Transferencia recibida',
  TRANSFERENCIA_CANCELADA: 'Transferencia cancelada',
  TRANSFERENCIA_DIFERENCIA: 'Diferencia de transferencia',
  MERMA: 'Merma',
  ANULACION: 'Anulación',
};
export const MOTIVOS: Record<MotivoMovimiento, string> = {
  ERROR_DE_CARGA: 'Error de carga',
  DIFERENCIA_DE_RECUENTO: 'Diferencia de recuento',
  DEVOLUCION: 'Devolución',
  OTRO: 'Otro',
  ROTURA: 'Rotura',
  VENCIDO: 'Vencido',
  ROBO: 'Robo',
  CONSUMO_INTERNO: 'Consumo interno',
  FALTANTE: 'Faltante',
};

type Fila = {
  id: string;
  creadoEn: Date;
  tipo: TipoMovimiento;
  cantidad: Prisma.Decimal;
  stockResultante: Prisma.Decimal;
  // Si se cargó por bulto (HU-02-09): 3 y "Caja x 12".
  bultos: number | null;
  presentacion: string | null;
  motivo: MotivoMovimiento | null;
  observacion: string | null;
  // La operación original. null = no es de una transferencia.
  transferenciaId: string | null;
  // El recuento que lo ajustó. null = no es de un recuento.
  recuentoId: string | null;
  // El que anula. null = no es una anulación.
  anulaTipo: TipoMovimiento | null;
  anulaMotivo: MotivoMovimiento | null;
  anulaCreadoEn: Date | null;
  // La que lo anuló. null = sigue vigente.
  anulacionAutor: string | null;
  anulacionCreadoEn: Date | null;
  autor: string;
  sucursal: string;
  // El que se abre: en una variante, el que la agrupa.
  productoId: string;
  nombre: string;
  variante: string | null;
  sku: string;
  unidadMedida: UnidadMedida;
};

// Historial de movimientos (HU-02-29). No hay forma de editarlos ni de borrarlos: se
// escriben solo con registrarMovimientos().
@Injectable()
export class HistorialStockService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly acceso: AccesoSucursalesService,
  ) {}

  // Del más nuevo al más viejo.
  async listar(
    negocioId: string,
    usuarioId: string,
    filtros: FiltrosHistorialDto,
  ) {
    const { donde, producto } = await this.filtrar(
      negocioId,
      usuarioId,
      filtros,
    );
    const total = await this.contar(negocioId, donde);
    const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
    // Si quedaron menos páginas que la pedida, se muestra la última.
    const pagina = Math.min(filtros.pagina ?? 1, paginas);
    const filas = total
      ? await this.leer(negocioId, donde, POR_PAGINA, (pagina - 1) * POR_PAGINA)
      : [];
    const lotes = await this.lotes(
      negocioId,
      filas.map((fila) => fila.id),
    );
    return {
      movimientos: filas.map(
        ({
          productoId,
          nombre,
          variante,
          sku,
          unidadMedida,
          anulaTipo,
          anulaMotivo,
          anulaCreadoEn,
          anulacionAutor,
          anulacionCreadoEn,
          ...datos
        }) => ({
          ...datos,
          // De qué lotes fue (HU-02-39). Vacío = no lleva control de vencimiento, o fue
          // todo sin lote.
          lotes: lotes.get(datos.id) ?? [],
          anula: anulaTipo && {
            tipo: anulaTipo,
            motivo: anulaMotivo,
            creadoEn: anulaCreadoEn,
          },
          anulacion: anulacionCreadoEn && {
            autor: anulacionAutor,
            creadoEn: anulacionCreadoEn,
          },
          // Un ajuste o una merma que sigue vigente (HU-02-30).
          sePuedeAnular: esManual(datos) && !anulacionCreadoEn,
          producto: { id: productoId, nombre, variante, sku, unidadMedida },
        }),
      ),
      total,
      pagina,
      paginas,
      // El del filtro, para mostrar cuál es. null = no se eligió uno.
      producto,
    };
  }

  // Un Excel con todos los que coinciden, en el mismo orden.
  async exportar(
    negocioId: string,
    usuarioId: string,
    filtros: FiltrosHistorialDto,
  ) {
    const { donde, zonaHoraria } = await this.filtrar(
      negocioId,
      usuarioId,
      filtros,
    );
    if ((await this.contar(negocioId, donde)) > MAXIMO_EXCEL) {
      throw new BadRequestException(
        `Son más de ${MAXIMO_EXCEL.toLocaleString('es-AR')} movimientos: elegí un rango de fechas más corto para exportarlos`,
      );
    }
    const filas = await this.leer(negocioId, donde, MAXIMO_EXCEL);
    return crearExcel(
      'Movimientos',
      zonaHoraria,
      await this.columnas(negocioId, zonaHoraria, filas),
      filas,
    );
  }

  // Todos los de la empresa, también los de sucursales desactivadas, para que el Dueño
  // se los lleve al darla de baja (HU-01-33). null = son más que el máximo.
  async todos(negocioId: string, zonaHoraria: string, maximo: number) {
    const donde = Prisma.sql`m.negocio_id = ${negocioId}`;
    if ((await this.contar(negocioId, donde)) > maximo) return null;
    const filas = await this.leer(negocioId, donde, maximo);
    return {
      columnas: await this.columnas(negocioId, zonaHoraria, filas),
      filas,
    };
  }

  private async columnas(
    negocioId: string,
    zonaHoraria: string,
    filas: Fila[],
  ): Promise<Columna<Fila>[]> {
    const lotes = await this.lotes(
      negocioId,
      filas.map((fila) => fila.id),
    );
    const fechas = new Intl.DateTimeFormat('es-AR', {
      dateStyle: 'short',
      timeStyle: 'short',
      hourCycle: 'h23',
      timeZone: zonaHoraria,
    });
    return [
      { titulo: 'Fecha', ancho: 17, valor: (m) => m.creadoEn },
      { titulo: 'Producto', ancho: 36, valor: conVariante },
      { titulo: 'SKU', ancho: 18, valor: (m) => m.sku },
      { titulo: 'Sucursal', ancho: 20, valor: (m) => m.sucursal },
      { titulo: 'Tipo', ancho: 27, valor: (m) => TIPOS[m.tipo] },
      { titulo: 'Cantidad', ancho: 11, valor: (m) => Number(m.cantidad) },
      {
        titulo: 'Stock resultante',
        ancho: 16,
        valor: (m) => Number(m.stockResultante),
      },
      {
        titulo: 'Unidad',
        ancho: 9,
        valor: (m) => ABREVIATURAS[m.unidadMedida],
      },
      {
        titulo: 'Bultos',
        ancho: 20,
        valor: (m) => m.bultos && `${m.bultos} × ${m.presentacion}`,
      },
      {
        titulo: 'Lotes',
        ancho: 36,
        valor: (m) =>
          lotes
            .get(m.id)
            ?.map(
              ({ codigo, vencimiento, cantidad }) =>
                `${codigo} (vence ${textoDia(vencimiento)}): ${textoCantidad(cantidad)}`,
            )
            .join('; ') ?? null,
      },
      {
        titulo: 'Motivo',
        ancho: 23,
        valor: (m) => m.motivo && MOTIVOS[m.motivo],
      },
      { titulo: 'Observación', ancho: 40, valor: (m) => m.observacion },
      {
        titulo: 'Anulación',
        ancho: 34,
        valor: (m) => {
          if (m.anulacionCreadoEn) {
            return `Anulado el ${fechas.format(m.anulacionCreadoEn)}`;
          }
          if (!m.anulaTipo || !m.anulaCreadoEn) return null;
          return `Anula: ${TIPOS[m.anulaTipo].toLowerCase()} del ${fechas.format(m.anulaCreadoEn)}`;
        },
      },
      { titulo: 'Usuario', ancho: 24, valor: (m) => m.autor },
    ];
  }

  // Solo quienes tienen algún movimiento en sus sucursales: puede no tener permiso
  // para ver a los demás.
  async usuarios(negocioId: string, usuarioId: string) {
    const sucursales = await this.acceso.disponibles(usuarioId);
    const usuarios = await this.prisma.deEmpresa(negocioId).usuario.findMany({
      where: {
        movimientosStock: {
          some: { sucursalId: { in: sucursales.map((s) => s.id) } },
        },
      },
      orderBy: [{ nombre: 'asc' }, { apellido: 'asc' }],
      select: { id: true, nombre: true, apellido: true, esCompartida: true },
    });
    return usuarios.map((usuario) => ({
      id: usuario.id,
      nombre: usuario.esCompartida ? AUTOR_COMPARTIDO : nombreCompleto(usuario),
    }));
  }

  private async filtrar(
    negocioId: string,
    usuarioId: string,
    filtros: FiltrosHistorialDto,
  ) {
    const { buscar, sucursal, tipo, usuario, desde, hasta } = filtros;
    const db = this.prisma.deEmpresa(negocioId);
    if (sucursal) await this.acceso.exigir(usuarioId, sucursal);
    const sucursales = sucursal
      ? [sucursal]
      : await this.acceso.paraConsultar(usuarioId);
    const { zonaHoraria } = await db.negocio.findFirstOrThrow({
      select: { zonaHoraria: true },
    });
    const producto = filtros.producto
      ? await db.producto.findFirst({
          where: { id: filtros.producto },
          select: { id: true, nombre: true, variante: true },
        })
      : null;
    if (filtros.producto && !producto) {
      throw new NotFoundException('No encontrado');
    }

    const condiciones = [
      Prisma.sql`m.negocio_id = ${negocioId}`,
      // '' = en ninguna: todavía no le asignaron sucursales.
      Prisma.sql`m.sucursal_id IN (${Prisma.join(sucursales.length ? sucursales : [''])})`,
    ];
    if (producto) {
      condiciones.push(Prisma.sql`m.producto_id IN (
        SELECT v.id FROM productos v
        WHERE v.negocio_id = ${negocioId}
          AND (v.id = ${producto.id} OR v.producto_padre_id = ${producto.id}))`);
    }
    if (buscar) {
      // Por el SKU del producto que las agrupa aparecen todas sus variantes.
      condiciones.push(Prisma.sql`m.producto_id IN (
        SELECT v.id FROM productos v
        JOIN productos p ON p.id = COALESCE(v.producto_padre_id, v.id)
        WHERE v.negocio_id = ${negocioId}
          AND ((${coincide(buscar, 'v')}) OR (${coincide(buscar, 'p')})))`);
    }
    if (tipo) condiciones.push(Prisma.sql`m.tipo = ${tipo}`);
    if (usuario) condiciones.push(Prisma.sql`m.usuario_id = ${usuario}`);
    // Los días son los de la empresa, completos.
    if (desde) {
      const anterior = finDelDia(sumarDias(desde, -1), zonaHoraria);
      condiciones.push(Prisma.sql`m.creado_en > ${anterior}`);
    }
    if (hasta) {
      condiciones.push(
        Prisma.sql`m.creado_en <= ${finDelDia(hasta, zonaHoraria)}`,
      );
    }
    return { donde: Prisma.join(condiciones, ' AND '), producto, zonaHoraria };
  }

  private async contar(negocioId: string, donde: Prisma.Sql) {
    const [{ cuantos }] = await this.prisma
      .deEmpresa(negocioId)
      .$queryRaw<{ cuantos: bigint }[]>(
        Prisma.sql`SELECT COUNT(*) AS cuantos FROM movimientos_stock m WHERE ${donde}`,
      );
    return Number(cuantos);
  }

  // Los de cada movimiento que los tenga, por tandas: la exportación puede traer miles.
  private async lotes(negocioId: string, ids: string[]) {
    const porMovimiento = new Map<string, ReturnType<typeof aLotes>>();
    for (let i = 0; i < ids.length; i += TANDA) {
      const movimientos = await this.prisma
        .deEmpresa(negocioId)
        .movimientoStock.findMany({
          where: { id: { in: ids.slice(i, i + TANDA) }, lotes: { some: {} } },
          select: { id: true, lotes: LOTES_DE_MOVIMIENTO },
        });
      for (const { id, lotes } of movimientos) {
        porMovimiento.set(id, aLotes(lotes));
      }
    }
    return porMovimiento;
  }

  private leer(
    negocioId: string,
    donde: Prisma.Sql,
    cuantos: number,
    desde = 0,
  ) {
    // Primero se eligen los de la página y recién después se buscan sus datos.
    return this.prisma.deEmpresa(negocioId).$queryRaw<Fila[]>(Prisma.sql`
      SELECT m.id, m.creado_en AS creadoEn, m.tipo, m.cantidad,
        m.stock_resultante AS stockResultante, m.bultos, m.presentacion,
        m.motivo, m.observacion, m.autor,
        m.transferencia_id AS transferenciaId, m.recuento_id AS recuentoId,
        o.tipo AS anulaTipo, o.motivo AS anulaMotivo, o.creado_en AS anulaCreadoEn,
        a.autor AS anulacionAutor, a.creado_en AS anulacionCreadoEn,
        s.nombre AS sucursal, COALESCE(v.producto_padre_id, v.id) AS productoId,
        v.nombre, v.variante, v.sku, v.unidad_medida AS unidadMedida
      FROM (
        SELECT m.* FROM movimientos_stock m
        WHERE ${donde}
        ORDER BY m.creado_en DESC, m.id DESC
        LIMIT ${cuantos} OFFSET ${desde}
      ) m
      JOIN productos v ON v.id = m.producto_id
      JOIN sucursales s ON s.id = m.sucursal_id
      LEFT JOIN movimientos_stock o
        ON o.id = m.anula_id AND o.negocio_id = m.negocio_id
      LEFT JOIN movimientos_stock a
        ON a.anula_id = m.id AND a.negocio_id = m.negocio_id
      ORDER BY m.creado_en DESC, m.id DESC`);
  }
}
