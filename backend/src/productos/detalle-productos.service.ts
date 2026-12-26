import { Injectable, NotFoundException } from '@nestjs/common';
import { DATOS_CATEGORIA } from '../categorias/categorias.js';
import { Prisma } from '../generated/prisma/client.js';
import { DATOS_MARCA } from '../marcas/marcas.js';
import { PermisosService } from '../permisos/permisos.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  aLotes,
  buscarLotes,
  LOTES_DE_MOVIMIENTO,
  sumarLotes,
} from '../stock/lotes.js';
import { A_REPONER, type Nivel, nivelDe } from '../stock/niveles.js';
import { buscarPorLlegar } from '../stock/por-llegar.js';
import { buscarReservado, conDisponible } from '../stock/reservas.js';
import { AccesoSucursalesService } from '../sucursales/acceso-sucursales.service.js';
import { POR_PAGINA } from './busqueda.js';
import { margenDe } from './precios.js';
import { aPresentacion, PRESENTACIONES } from './presentaciones.js';

// Los del producto suelto: los demás van con su presentación.
const CODIGOS = {
  where: { presentacionId: null },
  orderBy: [{ creadoEn: 'asc' }, { codigo: 'asc' }],
  select: { codigo: true },
} satisfies Prisma.Producto$codigosBarrasArgs;

type FilaDeStock = {
  productoId: string;
  sucursalId: string;
  cantidad: Prisma.Decimal;
  minimo: Prisma.Decimal | null;
  maximo: Prisma.Decimal | null;
  reponer: Prisma.Decimal | null;
  nivel: Nivel;
  ubicacion: string | null;
};

// Detalle de un producto (HU-02-03). El stock y los movimientos son los de todas las
// sucursales en las que trabaja quien consulta, no solo los de la elegida.
@Injectable()
export class DetalleProductosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permisos: PermisosService,
    private readonly acceso: AccesoSucursalesService,
  ) {}

  async ver(negocioId: string, usuarioId: string, id: string) {
    const { permisos } = await this.permisos.delUsuario(usuarioId);
    // Una variante se ve en el producto que la agrupa: acá no se encuentra.
    const producto = await this.prisma.deEmpresa(negocioId).producto.findFirst({
      where: { id, productoPadreId: null },
      select: {
        id: true,
        sku: true,
        nombre: true,
        descripcion: true,
        unidadMedida: true,
        precioCosto: true,
        precioVenta: true,
        alicuotaIva: true,
        imagen: true,
        activo: true,
        conVariantes: true,
        controlaVencimiento: true,
        categoria: { select: DATOS_CATEGORIA },
        marca: { select: DATOS_MARCA },
        codigosBarras: CODIGOS,
        presentaciones: PRESENTACIONES,
        variantes: {
          orderBy: { ordenVariante: 'asc' },
          select: {
            id: true,
            variante: true,
            sku: true,
            precioVenta: true,
            codigosBarras: CODIGOS,
            presentaciones: PRESENTACIONES,
          },
        },
      },
    });
    if (!producto) throw new NotFoundException('No encontrado');

    const { precioCosto, codigosBarras, presentaciones, variantes, ...datos } =
      producto;
    const verCostos = permisos.includes('costos.ver');
    // Sin permiso no viene: es distinto de no tener el costo cargado.
    const margen = (precio: Prisma.Decimal) =>
      verCostos ? { margen: margenDe(precio, precioCosto) } : {};
    return {
      ...datos,
      ...(verCostos && { precioCosto }),
      ...margen(datos.precioVenta),
      codigosBarras: codigosBarras.map((c) => c.codigo),
      presentaciones: presentaciones.map(aPresentacion),
      variantes: variantes.map((v) => ({
        ...v,
        ...margen(v.precioVenta),
        codigosBarras: v.codigosBarras.map((c) => c.codigo),
        presentaciones: v.presentaciones.map(aPresentacion),
      })),
      // null = sin permiso para verlo.
      stock: permisos.includes('stock.ver')
        ? await this.stock(
            negocioId,
            usuarioId,
            datos.conVariantes ? variantes : [{ id, variante: null }],
            datos.controlaVencimiento,
          )
        : null,
    };
  }

  // Los últimos primero. Con variantes, los de todas juntas.
  async movimientos(
    negocioId: string,
    usuarioId: string,
    id: string,
    pedida = 1,
  ) {
    const db = this.prisma.deEmpresa(negocioId);
    const producto = await db.producto.findFirst({
      where: { id, productoPadreId: null },
      select: { id: true },
    });
    if (!producto) throw new NotFoundException('No encontrado');

    const sucursales = await this.acceso.disponibles(usuarioId);
    const where = {
      producto: { OR: [{ id }, { productoPadreId: id }] },
      sucursalId: { in: sucursales.map((s) => s.id) },
    } satisfies Prisma.MovimientoStockWhereInput;
    const total = await db.movimientoStock.count({ where });
    const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
    // Si quedaron menos páginas que la pedida, se muestra la última.
    const pagina = Math.min(pedida, paginas);
    const movimientos = await db.movimientoStock.findMany({
      where,
      orderBy: [{ creadoEn: 'desc' }, { id: 'desc' }],
      skip: (pagina - 1) * POR_PAGINA,
      take: POR_PAGINA,
      select: {
        id: true,
        tipo: true,
        cantidad: true,
        stockResultante: true,
        bultos: true,
        presentacion: true,
        lotes: LOTES_DE_MOVIMIENTO,
        motivo: true,
        observacion: true,
        transferenciaId: true,
        recuentoId: true,
        anula: { select: { tipo: true, motivo: true, creadoEn: true } },
        anulacion: { select: { autor: true, creadoEn: true } },
        autor: true,
        creadoEn: true,
        producto: { select: { variante: true } },
        sucursal: { select: { nombre: true } },
      },
    });
    return {
      movimientos: movimientos.map(
        ({ producto, sucursal, lotes, ...datos }) => ({
          ...datos,
          lotes: aLotes(lotes),
          variante: producto.variante,
          sucursal: sucursal.nombre,
        }),
      ),
      total,
      pagina,
      paginas,
    };
  }

  // Lo que hay de cada uno, en el orden del selector: la sucursal principal primero.
  private async stock(
    negocioId: string,
    usuarioId: string,
    productos: { id: string; variante: string | null }[],
    controlaVencimiento: boolean,
  ) {
    const sucursales = await this.acceso.disponibles(usuarioId);
    const filas =
      sucursales.length && productos.length
        ? await this.prisma.deEmpresa(negocioId).$queryRaw<
            FilaDeStock[]
          >(Prisma.sql`
              SELECT s.producto_id AS productoId, s.sucursal_id AS sucursalId,
                s.cantidad, s.stock_minimo AS minimo, s.stock_maximo AS maximo,
                s.ubicacion, ${A_REPONER} AS reponer,
                ${nivelDe(Prisma.sql`s.cantidad`, Prisma.sql`s.stock_minimo`)} AS nivel
              FROM stock s
              WHERE s.negocio_id = ${negocioId}
                AND s.producto_id IN (${Prisma.join(productos.map((p) => p.id))})
                AND s.sucursal_id IN (${Prisma.join(sucursales.map((s) => s.id))})`)
        : [];
    const enCamino = await buscarPorLlegar(
      this.prisma.deEmpresa(negocioId),
      negocioId,
      productos.map((p) => p.id),
      sucursales.map((s) => s.id),
    );
    const reservas = await buscarReservado(
      this.prisma.deEmpresa(negocioId),
      negocioId,
      productos.map((p) => p.id),
      sucursales.map((s) => s.id),
    );
    const lotes = controlaVencimiento
      ? await buscarLotes(
          this.prisma.deEmpresa(negocioId),
          productos.map((p) => p.id),
          sucursales.map((s) => s.id),
        )
      : [];
    // null = no lleva control de vencimiento (HU-02-39).
    const lotesEn = (
      productoId: string,
      sucursalId: string,
      cantidad: Prisma.Decimal,
    ) => {
      if (!controlaVencimiento) return null;
      const suyos = lotes.filter(
        (l) => l.productoId === productoId && l.sucursalId === sucursalId,
      );
      return {
        lista: suyos.map(({ productoId: _, sucursalId: __, ...lote }) => lote),
        // Con la lista, suma el stock. Negativo = salió más de lo que había.
        sinLote: cantidad.minus(sumarLotes(suyos)),
      };
    };
    return productos.map(({ id, variante }) => {
      const suyas = filas.filter((f) => f.productoId === id);
      const entregas = enCamino.filter((e) => e.productoId === id);
      const suReserva = reservas.filter((r) => r.productoId === id);
      const total = Prisma.Decimal.sum(0, ...suyas.map((f) => f.cantidad));
      return {
        id,
        variante,
        total,
        // Del total (HU-02-42).
        ...conDisponible(total, suReserva),
        // Cada entrega en camino, primero la que llega antes (HU-02-41). No suma en el
        // total.
        porLlegar: entregas.map(({ productoId: _, ...entrega }) => entrega),
        sucursales: sucursales.flatMap((sucursal) =>
          suyas
            .filter((f) => f.sucursalId === sucursal.id)
            .map(({ cantidad, minimo, maximo, reponer, nivel, ubicacion }) => ({
              id: sucursal.id,
              nombre: sucursal.nombre,
              cantidad,
              ...conDisponible(
                cantidad,
                suReserva.filter((r) => r.sucursalId === sucursal.id),
              ),
              minimo,
              maximo,
              reponer,
              nivel,
              ubicacion,
              lotes: lotesEn(id, sucursal.id, cantidad),
            })),
        ),
      };
    });
  }
}
