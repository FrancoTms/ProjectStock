import { Injectable } from '@nestjs/common';
import { DATOS_CATEGORIA } from '../categorias/categorias.js';
import { Prisma } from '../generated/prisma/client.js';
import { PermisosService } from '../permisos/permisos.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AccesoSucursalesService } from '../sucursales/acceso-sucursales.service.js';
import type { ListarProductosDto, Orden } from './dto/listar-productos.dto.js';

const POR_PAGINA = 20;

const COLUMNAS: Record<Orden, Prisma.Sql> = {
  nombre: Prisma.sql`p.nombre`,
  precio: Prisma.sql`t.desde`,
  stock: Prisma.sql`t.cantidad`,
};

type FilaDeLista = {
  id: string;
  desde: Prisma.Decimal;
  hasta: Prisma.Decimal;
  // null = no puede ver el stock o no tiene ninguna sucursal.
  cantidad: Prisma.Decimal | null;
};

// Cada palabra tiene que estar en el nombre, la variante, el SKU o un código de
// barras del mismo producto o variante: "remera rojo" encuentra la remera roja.
const coincide = (buscar: string) =>
  Prisma.join(
    buscar.split(/\s+/).map((palabra) => {
      const patron = `%${palabra.replace(/[!%_]/g, '!$&')}%`;
      return Prisma.sql`(
        b.nombre LIKE ${patron} ESCAPE '!'
        OR b.variante LIKE ${patron} ESCAPE '!'
        OR b.sku LIKE ${patron} ESCAPE '!'
        OR EXISTS (
          SELECT 1 FROM codigos_barras c
          WHERE c.producto_id = b.id AND c.codigo LIKE ${patron} ESCAPE '!'
        ))`;
    }),
    ' AND ',
  );

// Listado y búsqueda (HU-02-02). Un producto con variantes ocupa un solo lugar, con
// el stock sumado de todas (HU-02-17).
@Injectable()
export class ListadoProductosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permisos: PermisosService,
    private readonly acceso: AccesoSucursalesService,
  ) {}

  async listar(
    negocioId: string,
    usuarioId: string,
    {
      buscar,
      categoria,
      estado,
      stock,
      orden,
      direccion,
      pagina: pedida,
    }: ListarProductosDto,
  ) {
    // Filtrar u ordenar por stock también lo muestra.
    if (stock || orden === 'stock') {
      await this.permisos.exigir(usuarioId, ['stock.ver']);
    }
    const db = this.prisma.deEmpresa(negocioId);
    const sucursales = await this.sucursalesVisibles(usuarioId);

    const filtros = [
      Prisma.sql`p.negocio_id = ${negocioId}`,
      Prisma.sql`p.producto_padre_id IS NULL`,
    ];
    if (categoria) {
      filtros.push(Prisma.sql`p.categoria_id IN (
        SELECT c.id FROM categorias c
        WHERE c.negocio_id = ${negocioId}
          AND (c.id = ${categoria} OR c.categoria_padre_id = ${categoria}))`);
    }
    if (estado !== 'todos') {
      filtros.push(Prisma.sql`p.activo = ${estado !== 'inactivos'}`);
    }
    if (stock === 'con') filtros.push(Prisma.sql`t.cantidad > 0`);
    if (stock === 'sin') filtros.push(Prisma.sql`t.cantidad <= 0`);
    if (buscar) {
      filtros.push(Prisma.sql`p.id IN (
        SELECT COALESCE(b.producto_padre_id, b.id) FROM productos b
        WHERE b.negocio_id = ${negocioId} AND ${coincide(buscar)})`);
    }
    // Lo que se vende: cada producto simple o las variantes del que las agrupa.
    const desdeProductos = Prisma.sql`
      FROM productos p
      JOIN (
        SELECT COALESCE(v.producto_padre_id, v.id) AS id,
          MIN(v.precio_venta) AS desde,
          MAX(v.precio_venta) AS hasta,
          SUM(s.cantidad) AS cantidad
        FROM productos v
        LEFT JOIN stock s
          ON s.producto_id = v.id AND s.sucursal_id IN (${Prisma.join(sucursales)})
        WHERE v.negocio_id = ${negocioId} AND v.con_variantes = false
        GROUP BY COALESCE(v.producto_padre_id, v.id)
      ) t ON t.id = p.id
      WHERE ${Prisma.join(filtros, ' AND ')}`;

    const [{ cuantos }] = await db.$queryRaw<{ cuantos: bigint }[]>(
      Prisma.sql`SELECT COUNT(*) AS cuantos ${desdeProductos}`,
    );
    const total = Number(cuantos);
    const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
    // Si quedaron menos páginas que la pedida, se muestra la última.
    const pagina = Math.min(pedida ?? 1, paginas);
    const sentido = direccion === 'desc' ? Prisma.sql`DESC` : Prisma.sql`ASC`;
    const filas = total
      ? await db.$queryRaw<FilaDeLista[]>(Prisma.sql`
          SELECT p.id, t.desde, t.hasta, t.cantidad ${desdeProductos}
          ORDER BY ${COLUMNAS[orden ?? 'nombre']} ${sentido}, p.nombre, p.id
          LIMIT ${POR_PAGINA} OFFSET ${(pagina - 1) * POR_PAGINA}`)
      : [];

    return {
      productos: await this.conDatos(negocioId, filas, sucursales, buscar),
      total,
      pagina,
      paginas,
      // Para distinguir "no hay resultados" de "todavía no cargaste ninguno".
      hayProductos: total > 0 || (await db.producto.count()) > 0,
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
    buscar?: string | null,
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
          activo: true,
          categoria: { select: DATOS_CATEGORIA },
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
                select: { cantidad: true },
              },
            },
          },
        },
      }),
      buscar
        ? db.$queryRaw<{ id: string }[]>(Prisma.sql`
            SELECT b.id FROM productos b
            WHERE b.negocio_id = ${negocioId}
              AND (b.id IN (${Prisma.join(ids)})
                OR b.producto_padre_id IN (${Prisma.join(ids)}))
              AND ${coincide(buscar)}`)
        : [],
    ]);
    const porId = new Map(productos.map((p) => [p.id, p]));
    const coinciden = new Set(encontrados.map((e) => e.id));

    return filas.flatMap(({ id, desde, hasta, cantidad }) => {
      const producto = porId.get(id);
      if (!producto) return [];
      return {
        ...producto,
        precio: { desde, hasta },
        stock: cantidad,
        variantes: producto.variantes.map(({ stock, ...variante }) => ({
          ...variante,
          stock: stock.length
            ? Prisma.Decimal.sum(...stock.map((s) => s.cantidad))
            : null,
          // La encontró la búsqueda a ella, no al producto entero.
          encontrada: coinciden.has(variante.id) && !coinciden.has(id),
        })),
      };
    });
  }
}
