import { Injectable } from '@nestjs/common';
import { DATOS_CATEGORIA } from '../categorias/categorias.js';
import { Prisma } from '../generated/prisma/client.js';
import { DATOS_MARCA } from '../marcas/marcas.js';
import { PermisosService } from '../permisos/permisos.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { nivelDe } from '../stock/niveles.js';
import { buscarReservado } from '../stock/reservas.js';
import { claveDeUbicacion } from '../stock/ubicaciones.js';
import { AccesoSucursalesService } from '../sucursales/acceso-sucursales.service.js';
import { coincide, enCategoria, POR_PAGINA } from './busqueda.js';
import type { ListarProductosDto, Orden } from './dto/listar-productos.dto.js';
import { buscarPorCodigo } from './por-codigo.js';

const COLUMNAS: Record<Orden, Prisma.Sql> = {
  nombre: Prisma.sql`p.nombre`,
  precio: Prisma.sql`t.desde`,
  stock: Prisma.sql`t.cantidad`,
  ubicacion: Prisma.sql`t.ubicacion`,
};

const NIVEL_SUCURSAL = nivelDe(
  Prisma.sql`s.cantidad`,
  Prisma.sql`s.stock_minimo`,
);

type FilaDeLista = {
  id: string;
  desde: Prisma.Decimal;
  hasta: Prisma.Decimal;
  // null = no puede ver el stock o no tiene ninguna sucursal.
  cantidad: Prisma.Decimal | null;
};

// Listado y búsqueda (HU-02-02). Un producto con variantes ocupa un solo lugar, con
// el stock sumado de todas (HU-02-17).
@Injectable()
export class ListadoProductosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permisos: PermisosService,
    private readonly acceso: AccesoSucursalesService,
  ) {}

  // Una variante se ve en el detalle del producto que la agrupa.
  async porCodigo(negocioId: string, codigo: string) {
    const { id, productoPadreId } = await buscarPorCodigo(
      this.prisma.deEmpresa(negocioId),
      codigo,
    );
    return { id: productoPadreId ?? id };
  }

  async listar(
    negocioId: string,
    usuarioId: string,
    filtros: ListarProductosDto,
  ) {
    const db = this.prisma.deEmpresa(negocioId);
    const { desdeProductos, enOrden, sucursales, condiciones } =
      await this.filtrar(negocioId, usuarioId, filtros);

    const [{ cuantos }] = await db.$queryRaw<{ cuantos: bigint }[]>(
      Prisma.sql`SELECT COUNT(*) AS cuantos ${desdeProductos}`,
    );
    const total = Number(cuantos);
    const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
    // Si quedaron menos páginas que la pedida, se muestra la última.
    const pagina = Math.min(filtros.pagina ?? 1, paginas);
    const filas = total
      ? await db.$queryRaw<FilaDeLista[]>(Prisma.sql`
          SELECT p.id, t.desde, t.hasta, t.cantidad ${desdeProductos}
          ${enOrden}
          LIMIT ${POR_PAGINA} OFFSET ${(pagina - 1) * POR_PAGINA}`)
      : [];

    return {
      productos: await this.conDatos(negocioId, filas, sucursales, condiciones),
      total,
      pagina,
      paginas,
      // Para distinguir "no hay resultados" de "todavía no cargaste ninguno".
      hayProductos: total > 0 || (await db.producto.count()) > 0,
    };
  }

  // Los que muestra el listado con esos filtros, en el mismo orden y sin páginas: para
  // exportarlos (HU-02-16).
  async idsFiltrados(
    negocioId: string,
    usuarioId: string,
    filtros: ListarProductosDto,
    maximo: number,
  ) {
    const { desdeProductos, enOrden } = await this.filtrar(
      negocioId,
      usuarioId,
      filtros,
    );
    const filas = await this.prisma.deEmpresa(negocioId).$queryRaw<
      { id: string }[]
    >(Prisma.sql`
      SELECT p.id ${desdeProductos} ${enOrden} LIMIT ${maximo}`);
    return filas.map((fila) => fila.id);
  }

  private async filtrar(
    negocioId: string,
    usuarioId: string,
    {
      buscar,
      categoria,
      marca,
      estado,
      stock,
      orden,
      direccion,
    }: ListarProductosDto,
  ) {
    // Filtrar u ordenar por stock también lo muestra. La ubicación es parte de él.
    if (stock || orden === 'stock' || orden === 'ubicacion') {
      await this.permisos.exigir(usuarioId, ['stock.ver']);
    }
    const sucursales = await this.sucursalesVisibles(usuarioId);

    const filtros = [
      Prisma.sql`p.negocio_id = ${negocioId}`,
      Prisma.sql`p.producto_padre_id IS NULL`,
    ];
    if (categoria) filtros.push(enCategoria(negocioId, categoria));
    if (marca) filtros.push(Prisma.sql`p.marca_id = ${marca}`);
    if (estado !== 'todos') {
      filtros.push(Prisma.sql`p.activo = ${estado !== 'inactivos'}`);
    }
    if (stock === 'con') filtros.push(Prisma.sql`t.cantidad > 0`);
    if (stock === 'sin') filtros.push(Prisma.sql`t.cantidad <= 0`);
    // Alcanza con que esté así en una sucursal o, si tiene variantes, en una de ellas.
    const enNivel =
      stock === 'bajo' || stock === 'critico'
        ? Prisma.sql`EXISTS (
            SELECT 1 FROM stock s
            WHERE s.producto_id = b.id
              AND s.sucursal_id IN (${Prisma.join(sucursales)})
              AND ${NIVEL_SUCURSAL} = ${stock})`
        : null;
    if (enNivel) {
      filtros.push(Prisma.sql`p.id IN (
        SELECT COALESCE(b.producto_padre_id, b.id) FROM productos b
        WHERE b.negocio_id = ${negocioId} AND ${enNivel})`);
    }
    if (buscar) {
      filtros.push(Prisma.sql`p.id IN (
        SELECT COALESCE(b.producto_padre_id, b.id) FROM productos b
        WHERE b.negocio_id = ${negocioId} AND ${coincide(buscar, 'b', sucursales)})`);
    }
    // Con varias sucursales cada una tiene la suya: no hay un orden que valga para todas.
    // De las variantes, la primera que se encuentra al recorrer.
    const ubicacion =
      orden === 'ubicacion' && sucursales.length === 1
        ? Prisma.sql`MIN(${claveDeUbicacion(Prisma.sql`s.ubicacion`)})`
        : Prisma.sql`NULL`;
    // Lo que se vende: cada producto simple o las variantes del que las agrupa.
    const desdeProductos = Prisma.sql`
      FROM productos p
      JOIN (
        SELECT COALESCE(v.producto_padre_id, v.id) AS id,
          MIN(v.precio_venta) AS desde,
          MAX(v.precio_venta) AS hasta,
          SUM(s.cantidad) AS cantidad,
          ${ubicacion} AS ubicacion
        FROM productos v
        LEFT JOIN stock s
          ON s.producto_id = v.id AND s.sucursal_id IN (${Prisma.join(sucursales)})
        WHERE v.negocio_id = ${negocioId} AND v.con_variantes = false
        GROUP BY COALESCE(v.producto_padre_id, v.id)
      ) t ON t.id = p.id
      WHERE ${Prisma.join(filtros, ' AND ')}`;
    // Los que no tienen van al final, en los dos sentidos.
    const sinUbicacion =
      orden === 'ubicacion' ? Prisma.sql`t.ubicacion IS NULL,` : Prisma.empty;
    const sentido = direccion === 'desc' ? Prisma.sql`DESC` : Prisma.sql`ASC`;
    return {
      desdeProductos,
      enOrden: Prisma.sql`
        ORDER BY ${sinUbicacion} ${COLUMNAS[orden ?? 'nombre']} ${sentido}, p.nombre, p.id`,
      sucursales,
      // Lo que puede cumplir una variante sola.
      condiciones: [
        buscar && coincide(buscar, 'b', sucursales),
        enNivel,
      ].filter((c) => !!c),
    };
  }

  // En las que se suma el stock. '' = en ninguna.
  private async sucursalesVisibles(usuarioId: string) {
    const { permisos } = await this.permisos.delUsuario(usuarioId);
    if (!permisos.includes('stock.ver')) return [''];
    const sucursales = await this.acceso.paraConsultar(usuarioId);
    return sucursales.length ? sucursales : [''];
  }

  private async conDatos(
    negocioId: string,
    filas: FilaDeLista[],
    sucursales: string[],
    // Lo que se filtró y puede cumplir una variante sola. b: la tabla productos.
    condiciones: Prisma.Sql[],
  ) {
    if (!filas.length) return [];
    const db = this.prisma.deEmpresa(negocioId);
    const ids = filas.map((fila) => fila.id);
    const [productos, encontrados] = await Promise.all([
      db.producto.findMany({
        where: { id: { in: ids } },
        select: {
          id: true,
          sku: true,
          nombre: true,
          unidadMedida: true,
          imagen: true,
          activo: true,
          categoria: { select: DATOS_CATEGORIA },
          marca: { select: DATOS_MARCA },
          stock: {
            where: { sucursalId: { in: sucursales } },
            select: { ubicacion: true },
          },
          variantes: {
            orderBy: { ordenVariante: 'asc' },
            select: {
              id: true,
              sku: true,
              variante: true,
              precioVenta: true,
              activo: true,
              stock: {
                where: { sucursalId: { in: sucursales } },
                select: { cantidad: true, ubicacion: true },
              },
            },
          },
        },
      }),
      condiciones.length
        ? db.$queryRaw<{ id: string }[]>(Prisma.sql`
            SELECT b.id FROM productos b
            WHERE b.negocio_id = ${negocioId}
              AND (b.id IN (${Prisma.join(ids)})
                OR b.producto_padre_id IN (${Prisma.join(ids)}))
              AND ${Prisma.join(condiciones, ' AND ')}`)
        : [],
    ]);
    const porId = new Map(productos.map((p) => [p.id, p]));
    const coinciden = new Set(encontrados.map((e) => e.id));

    // Lo apartado de cada uno en esas sucursales (HU-02-42). null = no puede ver el stock.
    const reservas = await buscarReservado(
      db,
      negocioId,
      productos.flatMap((p) => [p.id, ...p.variantes.map((v) => v.id)]),
      sucursales,
    );
    const reservadoDe = (cuales: string[]) =>
      Prisma.Decimal.sum(
        0,
        ...reservas
          .filter((r) => cuales.includes(r.productoId))
          .map((r) => r.cantidad),
      );

    return filas.flatMap(({ id, desde, hasta, cantidad }) => {
      const producto = porId.get(id);
      if (!producto) return [];
      return {
        ...producto,
        ubicacion: enUna(producto.stock),
        precio: { desde, hasta },
        stock: cantidad,
        reservado:
          cantidad && reservadoDe([id, ...producto.variantes.map((v) => v.id)]),
        variantes: producto.variantes.map(({ stock, ...variante }) => ({
          ...variante,
          stock: stock.length
            ? Prisma.Decimal.sum(...stock.map((s) => s.cantidad))
            : null,
          reservado: stock.length ? reservadoDe([variante.id]) : null,
          ubicacion: enUna(stock),
          // La encontraron los filtros a ella, no al producto entero.
          encontrada: coinciden.has(variante.id) && !coinciden.has(id),
        })),
      };
    });
  }
}

// null = sin cargar, o se ven varias sucursales: cada una tiene la suya.
const enUna = (stock: { ubicacion: string | null }[]) =>
  stock.length === 1 ? stock[0].ubicacion : null;
