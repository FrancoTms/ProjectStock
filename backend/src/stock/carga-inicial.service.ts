import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { registrarActividad } from '../auditoria/registrar-actividad.js';
import { DATOS_CATEGORIA } from '../categorias/categorias.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { coincide, enCategoria, POR_PAGINA } from '../productos/busqueda.js';
import { aPresentacion, PRESENTACIONES } from '../productos/presentaciones.js';
import { errorDeCantidad, textoCantidad } from '../productos/unidades.js';
import { conVariante } from '../productos/variantes.js';
import { AccesoSucursalesService } from '../sucursales/acceso-sucursales.service.js';
import { aUnidades } from './bultos.js';
import type {
  CargarStockInicialDto,
  ListarCargaInicialDto,
} from './dto/carga-inicial.dto.js';
import {
  bloquearStock,
  productoNoDisponible,
  registrarMovimientos,
} from './registrar-movimientos.js';

type Fila = {
  id: string;
  cantidad: Prisma.Decimal;
  conMovimientos: bigint;
};

// Las cantidades con las que arranca cada sucursal (HU-02-24). Un producto que ya
// tiene movimientos ahí se corrige con un ajuste.
@Injectable()
export class CargaInicialService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly acceso: AccesoSucursalesService,
  ) {}

  // Los productos activos que se venden, primero los que faltan cargar.
  async listar(
    negocioId: string,
    usuarioId: string,
    { sucursalId, buscar, categoria, pagina: pedida }: ListarCargaInicialDto,
  ) {
    await this.acceso.exigirParaOperar(usuarioId, [sucursalId]);
    const db = this.prisma.deEmpresa(negocioId);

    const filtros = [
      Prisma.sql`v.negocio_id = ${negocioId}`,
      Prisma.sql`v.activo = true`,
    ];
    if (categoria) filtros.push(enCategoria(negocioId, categoria));
    if (buscar) {
      // Por el SKU del producto que las agrupa aparecen todas sus variantes.
      filtros.push(
        Prisma.sql`((${coincide(buscar, 'v')}) OR (${coincide(buscar, 'p')}))`,
      );
    }
    const conMovimientos = Prisma.sql`EXISTS (
      SELECT 1 FROM movimientos_stock m
      WHERE m.producto_id = v.id AND m.sucursal_id = ${sucursalId})`;
    const desdeStock = Prisma.sql`
      FROM productos v
      JOIN productos p ON p.id = COALESCE(v.producto_padre_id, v.id)
      JOIN stock s ON s.producto_id = v.id AND s.sucursal_id = ${sucursalId}
      WHERE ${Prisma.join(filtros, ' AND ')}`;

    const [{ cuantos }] = await db.$queryRaw<{ cuantos: bigint }[]>(
      Prisma.sql`SELECT COUNT(*) AS cuantos ${desdeStock}`,
    );
    const total = Number(cuantos);
    const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
    // Si quedaron menos páginas que la pedida, se muestra la última.
    const pagina = Math.min(pedida ?? 1, paginas);
    const filas = total
      ? await db.$queryRaw<Fila[]>(Prisma.sql`
          SELECT v.id, s.cantidad, ${conMovimientos} AS conMovimientos
          ${desdeStock}
          ORDER BY conMovimientos, p.nombre, p.id, v.orden_variante, v.id
          LIMIT ${POR_PAGINA} OFFSET ${(pagina - 1) * POR_PAGINA}`)
      : [];

    return {
      productos: await this.conDatos(negocioId, filas),
      total,
      pagina,
      paginas,
      // Para distinguir "no hay resultados" de "todavía no cargaste ninguno".
      hayProductos:
        total > 0 || (await db.producto.count({ where: { activo: true } })) > 0,
    };
  }

  // Se cargan todos o ninguno.
  async cargar(
    negocioId: string,
    actorId: string,
    { sucursalId, productos: pedidos }: CargarStockInicialDto,
  ) {
    const [sucursal] = await this.acceso.exigirParaOperar(actorId, [
      sucursalId,
    ]);
    const productoIds = pedidos.map((p) => p.productoId);

    await this.prisma.deEmpresa(negocioId).$transaction(async (tx) => {
      // Si dos personas cargan el mismo a la vez, la segunda ya ve el movimiento.
      await bloquearStock(tx, negocioId, sucursalId, productoIds);
      const productos = await tx.producto.findMany({
        where: { id: { in: productoIds }, activo: true },
        orderBy: [{ nombre: 'asc' }, { ordenVariante: 'asc' }],
        select: { id: true, nombre: true, variante: true, unidadMedida: true },
      });
      if (productos.length !== productoIds.length) throw productoNoDisponible();
      const enUnidades = await aUnidades(
        tx,
        pedidos,
        new Map(
          productos.map((p) => [
            p.id,
            { nombre: conVariante(p), unidadMedida: p.unidadMedida },
          ]),
        ),
      );
      const cantidades = new Map(
        enUnidades.map((p) => [p.productoId, p.cantidad]),
      );
      for (const producto of productos) {
        const error = errorDeCantidad(
          producto.unidadMedida,
          cantidades.get(producto.id)!,
        );
        if (error) {
          throw new BadRequestException(`${conVariante(producto)}: ${error}`);
        }
      }
      await this.exigirSinMovimientos(tx, sucursal, productos);

      await registrarMovimientos(tx, negocioId, {
        tipo: 'CARGA_INICIAL',
        sucursalId,
        usuarioId: actorId,
        movimientos: enUnidades,
      });
      const uno = productos.length === 1 ? productos[0] : null;
      await registrarActividad(tx, negocioId, {
        accion: 'stock.cargar_inicial',
        usuarioId: actorId,
        entidadId: uno?.id,
        entidad: uno
          ? conVariante(uno).slice(0, 255)
          : `${productos.length} productos`,
        despues: {
          stock: uno && cantidades.get(uno.id)!,
          productos: uno
            ? null
            : productos.map(
                (p) =>
                  `${conVariante(p)}: ${textoCantidad(cantidades.get(p.id)!)}`,
              ),
          sucursales: [sucursal.nombre],
        },
      });
    });
  }

  private async exigirSinMovimientos(
    tx: Prisma.TransactionClient,
    sucursal: { id: string; nombre: string },
    productos: { id: string; nombre: string; variante: string | null }[],
  ) {
    const movidos = await tx.movimientoStock.findMany({
      where: {
        sucursalId: sucursal.id,
        productoId: { in: productos.map((p) => p.id) },
      },
      distinct: ['productoId'],
      select: { productoId: true },
    });
    if (!movidos.length) return;
    const ids = new Set(movidos.map((m) => m.productoId));
    const conMovimientos = productos.filter((p) => ids.has(p.id));
    const demas = conMovimientos.length - 1;
    throw new ConflictException({
      statusCode: 409,
      error: 'Conflict',
      codigo: 'CON_MOVIMIENTOS',
      productoIds: conMovimientos.map((p) => p.id),
      message:
        `${conVariante(conMovimientos[0])}` +
        (demas ? ` y ${demas} más ya tienen` : ' ya tiene') +
        ` movimientos en ${sucursal.nombre}: para cambiar su stock usá un ajuste`,
    });
  }

  private async conDatos(negocioId: string, filas: Fila[]) {
    if (!filas.length) return [];
    const productos = await this.prisma.deEmpresa(negocioId).producto.findMany({
      where: { id: { in: filas.map((fila) => fila.id) } },
      select: {
        id: true,
        sku: true,
        nombre: true,
        variante: true,
        unidadMedida: true,
        controlaVencimiento: true,
        presentaciones: PRESENTACIONES,
        categoria: { select: DATOS_CATEGORIA },
        productoPadre: { select: { categoria: { select: DATOS_CATEGORIA } } },
      },
    });
    const porId = new Map(productos.map((p) => [p.id, p]));
    return filas.flatMap(({ id, cantidad, conMovimientos }) => {
      const producto = porId.get(id);
      if (!producto) return [];
      const { productoPadre, categoria, presentaciones, ...datos } = producto;
      return {
        ...datos,
        presentaciones: presentaciones.map(aPresentacion),
        categoria: productoPadre ? productoPadre.categoria : categoria,
        cantidad,
        conMovimientos: Boolean(conMovimientos),
      };
    });
  }
}
