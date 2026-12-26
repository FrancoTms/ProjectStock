import { BadRequestException, Injectable } from '@nestjs/common';
import { crearHoja, crearLibro } from '../archivos/excel.js';
import { nombreCompletoCategoria } from '../categorias/categorias.js';
import { Prisma, type UnidadMedida } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { enCategoria, POR_PAGINA } from '../productos/busqueda.js';
import { ABREVIATURAS } from '../productos/unidades.js';
import { conVariante } from '../productos/variantes.js';
import { AccesoSucursalesService } from '../sucursales/acceso-sucursales.service.js';
import type {
  FiltrosValorizacionDto,
  ListarAparteDto,
  MotivoAparte,
} from './dto/valorizacion.dto.js';

// Más que esto no se arma en un pedido: se pide filtrar.
const MAXIMO_EXCEL = 20_000;

// Lo que suma. Lo que no tiene costo y lo que está en negativo va aparte.
const SUMA = Prisma.sql`(s.cantidad > 0 AND v.precio_costo IS NOT NULL)`;
const APARTE: Record<MotivoAparte, Prisma.Sql> = {
  SIN_COSTO: Prisma.sql`(s.cantidad > 0 AND v.precio_costo IS NULL)`,
  NEGATIVO: Prisma.sql`(s.cantidad < 0)`,
};

// Cada producto y sucursal se redondea a centavos: así el total es la suma del detalle.
const A_COSTO = Prisma.sql`ROUND(s.cantidad * v.precio_costo, 2)`;
const A_VENTA = Prisma.sql`ROUND(s.cantidad * v.precio_venta, 2)`;

// v es lo que se vende; p, el mismo o, en las variantes, el que las agrupa: es el que
// tiene la categoría y la marca.
const DESDE = Prisma.sql`
  FROM stock s
  JOIN productos v ON v.id = s.producto_id
  JOIN productos p ON p.id = COALESCE(v.producto_padre_id, v.id)`;

const CON_GRUPOS = Prisma.sql`${DESDE}
  LEFT JOIN categorias c ON c.id = p.categoria_id
  LEFT JOIN categorias cp ON cp.id = c.categoria_padre_id
  LEFT JOIN marcas m ON m.id = p.marca_id`;

const COLUMNAS_GRUPOS = Prisma.sql`
  s.sucursal_id AS sucursalId, c.id AS categoriaId, c.nombre AS categoria,
  cp.nombre AS categoriaPadre, m.id AS marcaId, m.nombre AS marca`;

type Valores = { costo: Prisma.Decimal; venta: Prisma.Decimal };

type Clasificado = {
  sucursalId: string;
  // null = sin categoría.
  categoriaId: string | null;
  categoria: string | null;
  // null = es una principal.
  categoriaPadre: string | null;
  // null = sin marca.
  marcaId: string | null;
  marca: string | null;
};

type Conteo = Record<
  'productos' | 'inactivos' | 'sinCosto' | 'negativos',
  bigint
>;

type FilaAparte = {
  id: string;
  // El que se abre: en una variante, el que la agrupa.
  productoId: string;
  nombre: string;
  variante: string | null;
  sku: string;
  unidadMedida: UnidadMedida;
  activo: number;
  cantidad: Prisma.Decimal;
};

type FilaDeDetalle = Clasificado & {
  sucursal: string;
  nombre: string;
  variante: string | null;
  sku: string;
  unidadMedida: UnidadMedida;
  activo: number;
  cantidad: Prisma.Decimal;
  precioCosto: Prisma.Decimal | null;
  precioVenta: Prisma.Decimal;
  // null = sin costo cargado.
  costo: Prisma.Decimal | null;
  venta: Prisma.Decimal;
};

type Sucursal = { id: string; nombre: string };

// Valorización del inventario (HU-02-44): el stock de hoy, al último costo y al precio de
// venta. Incluye los productos inactivos que todavía tienen stock.
@Injectable()
export class ValorizacionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly acceso: AccesoSucursalesService,
  ) {}

  async totales(
    negocioId: string,
    usuarioId: string,
    filtros: FiltrosValorizacionDto,
  ) {
    const { donde, sucursales } = await this.filtrar(
      negocioId,
      usuarioId,
      filtros,
    );
    const db = this.prisma.deEmpresa(negocioId);
    const [grupos, [conteo]] = await Promise.all([
      db.$queryRaw<(Clasificado & Valores)[]>(Prisma.sql`
        SELECT ${COLUMNAS_GRUPOS}, SUM(${A_COSTO}) AS costo, SUM(${A_VENTA}) AS venta
        ${CON_GRUPOS}
        WHERE ${donde} AND ${SUMA}
        GROUP BY s.sucursal_id, c.id, c.nombre, cp.nombre, m.id, m.nombre`),
      // Uno que está en varias sucursales se cuenta una sola vez.
      db.$queryRaw<Conteo[]>(Prisma.sql`
        SELECT COUNT(DISTINCT IF(${SUMA}, v.id, NULL)) AS productos,
          COUNT(DISTINCT IF(${SUMA} AND NOT v.activo, v.id, NULL)) AS inactivos,
          COUNT(DISTINCT IF(${APARTE.SIN_COSTO}, v.id, NULL)) AS sinCosto,
          COUNT(DISTINCT IF(${APARTE.NEGATIVO}, v.id, NULL)) AS negativos
        ${DESDE}
        WHERE ${donde}`),
    ]);
    return {
      total: sumar(grupos),
      ...agrupar(grupos, sucursales),
      productos: Number(conteo.productos),
      inactivos: Number(conteo.inactivos),
      sinCosto: Number(conteo.sinCosto),
      negativos: Number(conteo.negativos),
    };
  }

  // Cada producto, con lo que hay en cada una de las sucursales donde pasa.
  async aparte(
    negocioId: string,
    usuarioId: string,
    { motivo, ...filtros }: ListarAparteDto,
  ) {
    const { donde, sucursales } = await this.filtrar(
      negocioId,
      usuarioId,
      filtros,
    );
    const db = this.prisma.deEmpresa(negocioId);
    const desdeAparte = Prisma.sql`${DESDE} WHERE ${donde} AND ${APARTE[motivo]}`;
    const [{ cuantos }] = await db.$queryRaw<{ cuantos: bigint }[]>(
      Prisma.sql`SELECT COUNT(DISTINCT v.id) AS cuantos ${desdeAparte}`,
    );
    const total = Number(cuantos);
    const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
    // Si quedaron menos páginas que la pedida, se muestra la última.
    const pagina = Math.min(filtros.pagina ?? 1, paginas);
    const filas = total
      ? await db.$queryRaw<FilaAparte[]>(Prisma.sql`
          SELECT v.id, p.id AS productoId, v.nombre, v.variante, v.sku,
            v.unidad_medida AS unidadMedida, v.activo, SUM(s.cantidad) AS cantidad
          ${desdeAparte}
          GROUP BY v.id, p.id
          ORDER BY p.nombre, p.id, v.orden_variante, v.id
          LIMIT ${POR_PAGINA} OFFSET ${(pagina - 1) * POR_PAGINA}`)
      : [];
    // Con una sola, el detalle repetiría el total.
    const porSucursal =
      sucursales.length > 1
        ? await db.stock.findMany({
            where: {
              productoId: { in: filas.map((f) => f.id) },
              sucursalId: { in: sucursales.map((s) => s.id) },
              cantidad: motivo === 'NEGATIVO' ? { lt: 0 } : { gt: 0 },
            },
            select: { productoId: true, sucursalId: true, cantidad: true },
          })
        : [];
    return {
      productos: filas.map((fila) => ({
        ...fila,
        activo: !!fila.activo,
        sucursales: sucursales.flatMap(({ id, nombre }) =>
          porSucursal
            .filter((s) => s.productoId === fila.id && s.sucursalId === id)
            .map(({ cantidad }) => ({ id, nombre, cantidad })),
        ),
      })),
      total,
      pagina,
      paginas,
    };
  }

  // Un Excel con los totales, el detalle de lo que suma y lo que va aparte. Todo sale de
  // la misma lectura, así las hojas coinciden entre sí.
  async exportar(
    negocioId: string,
    usuarioId: string,
    filtros: FiltrosValorizacionDto,
  ) {
    const { donde, sucursales } = await this.filtrar(
      negocioId,
      usuarioId,
      filtros,
    );
    const db = this.prisma.deEmpresa(negocioId);
    const filas = await db.$queryRaw<FilaDeDetalle[]>(Prisma.sql`
      SELECT ${COLUMNAS_GRUPOS}, su.nombre AS sucursal, v.nombre, v.variante, v.sku,
        v.unidad_medida AS unidadMedida, v.activo, s.cantidad,
        v.precio_costo AS precioCosto, v.precio_venta AS precioVenta,
        ${A_COSTO} AS costo, ${A_VENTA} AS venta
      ${CON_GRUPOS}
      JOIN sucursales su ON su.id = s.sucursal_id
      WHERE ${donde} AND s.cantidad <> 0
      ORDER BY p.nombre, p.id, v.orden_variante, v.id, su.es_principal DESC, su.nombre
      LIMIT ${MAXIMO_EXCEL + 1}`);
    if (filas.length > MAXIMO_EXCEL) {
      throw new BadRequestException(
        `Son más de ${MAXIMO_EXCEL.toLocaleString('es-AR')} renglones: elegí una sucursal, una categoría o una marca para exportarlos`,
      );
    }
    const { zonaHoraria } = await db.negocio.findFirstOrThrow({
      select: { zonaHoraria: true },
    });

    const suman = filas.filter(
      (f): f is FilaDeDetalle & Valores => f.cantidad.gt(0) && f.costo !== null,
    );
    const total = { nombre: 'Total', ...sumar(suman) };
    const { porSucursal, porCategoria, porMarca } = agrupar(suman, sucursales);

    const hojaDeTotales = (titulo: string, grupos: (typeof total)[]) =>
      crearHoja(
        `Por ${titulo.toLowerCase()}`,
        zonaHoraria,
        [
          { titulo, ancho: 36, valor: (g) => g.nombre },
          { titulo: 'Valor a costo', ancho: 18, valor: (g) => Number(g.costo) },
          { titulo: 'Valor a venta', ancho: 18, valor: (g) => Number(g.venta) },
          {
            titulo: 'Ganancia potencial',
            ancho: 19,
            valor: (g) => Number(g.ganancia),
          },
        ],
        [...grupos, total],
      );
    const hojaDeProductos = <F extends FilaDeDetalle>(
      nombre: string,
      suyas: F[],
      valores: { titulo: string; valor: (fila: F) => number | null }[],
    ) =>
      crearHoja(
        nombre,
        zonaHoraria,
        [
          { titulo: 'Producto', ancho: 36, valor: conVariante },
          { titulo: 'SKU', ancho: 18, valor: (f) => f.sku },
          {
            titulo: 'Categoría',
            ancho: 26,
            valor: (f) => f.categoria && nombreCategoria(f),
          },
          { titulo: 'Marca', ancho: 18, valor: (f) => f.marca },
          {
            titulo: 'Estado',
            ancho: 10,
            valor: (f) => (f.activo ? 'Activo' : 'Inactivo'),
          },
          {
            titulo: 'Sucursal',
            ancho: 20,
            valor: (f) => f.sucursal,
          },
          { titulo: 'Stock', ancho: 11, valor: (f) => Number(f.cantidad) },
          {
            titulo: 'Unidad',
            ancho: 9,
            valor: (f) => ABREVIATURAS[f.unidadMedida],
          },
          ...valores.map((columna) => ({ ...columna, ancho: 18 })),
        ],
        suyas,
      );

    return crearLibro([
      hojaDeTotales('Sucursal', porSucursal),
      hojaDeTotales('Categoría', porCategoria),
      hojaDeTotales('Marca', porMarca),
      hojaDeProductos('Detalle', suman, [
        { titulo: 'Costo', valor: (f) => Number(f.precioCosto) },
        { titulo: 'Precio de venta', valor: (f) => Number(f.precioVenta) },
        { titulo: 'Valor a costo', valor: (f) => Number(f.costo) },
        { titulo: 'Valor a venta', valor: (f) => Number(f.venta) },
        {
          titulo: 'Ganancia potencial',
          valor: (f) => Number(f.venta.minus(f.costo)),
        },
      ]),
      hojaDeProductos(
        'Sin costo',
        filas.filter((f) => f.cantidad.gt(0) && f.costo === null),
        [{ titulo: 'Precio de venta', valor: (f) => Number(f.precioVenta) }],
      ),
      hojaDeProductos(
        'Stock negativo',
        filas.filter((f) => f.cantidad.lt(0)),
        [
          {
            titulo: 'Costo',
            valor: (f) => f.precioCosto && Number(f.precioCosto),
          },
          { titulo: 'Precio de venta', valor: (f) => Number(f.precioVenta) },
        ],
      ),
    ]);
  }

  private async filtrar(
    negocioId: string,
    usuarioId: string,
    { sucursal, categoria, marca }: FiltrosValorizacionDto,
  ) {
    if (sucursal) await this.acceso.exigir(usuarioId, sucursal);
    const [aConsultar, disponibles] = await Promise.all([
      sucursal ? [sucursal] : this.acceso.paraConsultar(usuarioId),
      this.acceso.disponibles(usuarioId),
    ]);
    const condiciones = [
      Prisma.sql`s.negocio_id = ${negocioId}`,
      // '' = en ninguna: todavía no le asignaron sucursales.
      Prisma.sql`s.sucursal_id IN (${Prisma.join(aConsultar.length ? aConsultar : [''])})`,
    ];
    if (categoria) condiciones.push(enCategoria(negocioId, categoria));
    if (marca) condiciones.push(Prisma.sql`p.marca_id = ${marca}`);
    return {
      donde: Prisma.join(condiciones, ' AND '),
      // En el orden del selector: la principal primero.
      sucursales: disponibles.filter((s) => aConsultar.includes(s.id)),
    };
  }
}

const nombreCategoria = ({ categoria, categoriaPadre }: Clasificado) =>
  categoria === null
    ? 'Sin categoría'
    : nombreCompletoCategoria({
        nombre: categoria,
        categoriaPadre: categoriaPadre ? { nombre: categoriaPadre } : null,
      });

function sumar(filas: Valores[]) {
  const costo = Prisma.Decimal.sum(0, ...filas.map((f) => f.costo));
  const venta = Prisma.Decimal.sum(0, ...filas.map((f) => f.venta));
  // Negativa si se vende por debajo del costo.
  return { costo, venta, ganancia: venta.minus(costo) };
}

// Los mismos valores vistos de tres formas. Solo los grupos que tienen algo.
function agrupar(filas: (Clasificado & Valores)[], sucursales: Sucursal[]) {
  const nombres = new Map(sucursales.map((s) => [s.id, s.nombre]));
  const orden = sucursales.map((s) => s.id);
  return {
    porSucursal: agruparPor(
      filas,
      (f) => f.sucursalId,
      (f) => nombres.get(f.sucursalId) ?? '',
    ).toSorted((a, b) => orden.indexOf(a.id!) - orden.indexOf(b.id!)),
    porCategoria: agruparPor(filas, (f) => f.categoriaId, nombreCategoria),
    porMarca: agruparPor(
      filas,
      (f) => f.marcaId,
      (f) => f.marca ?? 'Sin marca',
    ),
  };
}

// Primero donde hay más dinero.
function agruparPor(
  filas: (Clasificado & Valores)[],
  idDe: (fila: Clasificado) => string | null,
  nombreDe: (fila: Clasificado) => string,
) {
  const grupos = new Map<string | null, (Clasificado & Valores)[]>();
  for (const fila of filas) {
    const id = idDe(fila);
    const suyas = grupos.get(id);
    if (suyas) suyas.push(fila);
    else grupos.set(id, [fila]);
  }
  return [...grupos]
    .map(([id, suyas]) => ({
      // null = los que no tienen.
      id,
      nombre: nombreDe(suyas[0]),
      ...sumar(suyas),
    }))
    .toSorted(
      (a, b) =>
        b.costo.comparedTo(a.costo) || a.nombre.localeCompare(b.nombre, 'es'),
    );
}
