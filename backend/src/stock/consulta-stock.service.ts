import { Injectable } from '@nestjs/common';
import { DATOS_CATEGORIA } from '../categorias/categorias.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { coincide, enCategoria, POR_PAGINA } from '../productos/busqueda.js';
import type { FiltrosDeListadoDto } from '../productos/dto/filtros-de-listado.dto.js';
import { AccesoSucursalesService } from '../sucursales/acceso-sucursales.service.js';
import type { ConsultarStockDto } from './dto/consultar-stock.dto.js';
import { A_REPONER, type Nivel, nivelDe, URGENCIA } from './niveles.js';
import {
  buscarPorLlegar,
  type EnCamino,
  resumirPorLlegar,
} from './por-llegar.js';
import { buscarReservado, conDisponible } from './reservas.js';
import { claveDeUbicacion } from './ubicaciones.js';

type Cantidades = {
  cantidad: Prisma.Decimal;
  // null = sin definir.
  minimo: Prisma.Decimal | null;
  maximo: Prisma.Decimal | null;
  // Para llegar al máximo; null = no hace falta o no tiene máximo.
  reponer: Prisma.Decimal | null;
  nivel: Nivel;
  // null = sin cargar. En un total de varias sucursales también: cada una tiene la suya.
  ubicacion: string | null;
};
type FilaDeStock = Cantidades & { id: string };
type FilaDeSucursal = Cantidades & { productoId: string; sucursalId: string };

const NIVEL_TOTAL = nivelDe(Prisma.sql`t.cantidad`, Prisma.sql`t.minimo`);
const NIVEL_SUCURSAL = nivelDe(
  Prisma.sql`s.cantidad`,
  Prisma.sql`s.stock_minimo`,
);

// Inventario (HU-02-23). Una fila por cada producto activo que se vende: cada
// variante va por separado, porque tiene su stock y su mínimo.
@Injectable()
export class ConsultaStockService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly acceso: AccesoSucursalesService,
  ) {}

  consultar(negocioId: string, usuarioId: string, filtros: ConsultarStockDto) {
    return this.listar(negocioId, usuarioId, filtros, false);
  }

  // Lo que hay que reponer, primero lo más urgente (HU-02-37): sin stock, crítico o
  // bajo en alguna de las sucursales que se ven. De cada producto vienen solo las
  // sucursales donde falta. Sin filtros, `total` es el indicador "Stock crítico".
  critico(negocioId: string, usuarioId: string, filtros: FiltrosDeListadoDto) {
    return this.listar(negocioId, usuarioId, filtros, true);
  }

  private async listar(
    negocioId: string,
    usuarioId: string,
    { buscar, categoria, estado, orden, pagina: pedida }: ConsultarStockDto,
    soloCritico: boolean,
  ) {
    const db = this.prisma.deEmpresa(negocioId);
    const { sucursal, disponibles } = await this.acceso.activa(usuarioId);
    const sucursales = sucursal ? [sucursal] : disponibles;
    // '' = en ninguna: todavía no le asignaron sucursales.
    const ids = Prisma.join(
      sucursales.length ? sucursales.map((s) => s.id) : [''],
    );

    const filtros = [
      Prisma.sql`v.negocio_id = ${negocioId}`,
      Prisma.sql`v.activo = true`,
    ];
    if (categoria) filtros.push(enCategoria(negocioId, categoria));
    if (buscar) {
      // Por el SKU del producto que las agrupa aparecen todas sus variantes.
      const dondeEsta = sucursales.map((s) => s.id);
      filtros.push(
        Prisma.sql`((${coincide(buscar, 'v', dondeEsta)}) OR (${coincide(buscar, 'p')}))`,
      );
    }
    if (estado) {
      // Con todas las sucursales, también si está así en una sola de ellas: el total
      // puede estar bien y faltar en un local.
      filtros.push(Prisma.sql`(${NIVEL_TOTAL} = ${estado} OR EXISTS (
        SELECT 1 FROM stock s
        WHERE s.producto_id = v.id AND s.sucursal_id IN (${ids})
          AND ${NIVEL_SUCURSAL} = ${estado}))`);
    }
    if (soloCritico) filtros.push(Prisma.sql`t.faltantes > 0`);
    const desdeStock = Prisma.sql`
      FROM productos v
      JOIN productos p ON p.id = COALESCE(v.producto_padre_id, v.id)
      JOIN (
        SELECT s.producto_id,
          SUM(s.cantidad) AS cantidad,
          SUM(s.stock_minimo) AS minimo,
          -- Si a alguna le falta, la suma no sería el máximo del total.
          IF(COUNT(s.stock_maximo) = COUNT(*), SUM(s.stock_maximo), NULL) AS maximo,
          SUM(${A_REPONER}) AS reponer,
          IF(COUNT(*) = 1, MAX(s.ubicacion), NULL) AS ubicacion,
          SUM(${NIVEL_SUCURSAL} <> 'normal') AS faltantes,
          -- La de la sucursal que está peor.
          MIN(${URGENCIA}) AS urgencia,
          MAX(s.cantidad <= 0 AND s.stock_minimo > 0) AS sin_con_minimo
        FROM stock s
        WHERE s.negocio_id = ${negocioId} AND s.sucursal_id IN (${ids})
        GROUP BY s.producto_id
      ) t ON t.producto_id = v.id
      WHERE ${Prisma.join(filtros, ' AND ')}`;

    // Sin stock y sin mínimo puede ser algo que ya no se repone: va después.
    const primero = soloCritico
      ? Prisma.sql`t.urgencia, t.sin_con_minimo DESC,`
      : orden === 'ubicacion'
        ? // Los que no tienen, al final.
          Prisma.sql`t.ubicacion IS NULL, ${claveDeUbicacion(Prisma.sql`t.ubicacion`)},`
        : Prisma.empty;

    const [{ cuantos }] = await db.$queryRaw<{ cuantos: bigint }[]>(
      Prisma.sql`SELECT COUNT(*) AS cuantos ${desdeStock}`,
    );
    const total = Number(cuantos);
    const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
    // Si quedaron menos páginas que la pedida, se muestra la última.
    const pagina = Math.min(pedida ?? 1, paginas);
    const filas = total
      ? await db.$queryRaw<FilaDeStock[]>(Prisma.sql`
          SELECT v.id, t.cantidad, t.minimo, t.maximo, t.reponer,
            t.ubicacion, ${NIVEL_TOTAL} AS nivel ${desdeStock}
          ORDER BY ${primero} p.nombre, p.id, v.orden_variante, v.id
          LIMIT ${POR_PAGINA} OFFSET ${(pagina - 1) * POR_PAGINA}`)
      : [];

    return {
      productos: await this.conDatos(negocioId, filas, sucursales, soloCritico),
      total,
      pagina,
      paginas,
      // Para distinguir "no hay resultados" de "todavía no cargaste ninguno".
      hayProductos:
        total > 0 || (await db.producto.count({ where: { activo: true } })) > 0,
    };
  }

  private async conDatos(
    negocioId: string,
    filas: FilaDeStock[],
    sucursales: { id: string; nombre: string }[],
    soloCritico: boolean,
  ) {
    if (!filas.length) return [];
    const db = this.prisma.deEmpresa(negocioId);
    const ids = filas.map((fila) => fila.id);
    const [productos, porSucursal, enCamino, reservas] = await Promise.all([
      db.producto.findMany({
        where: { id: { in: ids } },
        select: {
          id: true,
          sku: true,
          nombre: true,
          variante: true,
          unidadMedida: true,
          categoria: { select: DATOS_CATEGORIA },
          productoPadre: { select: { categoria: { select: DATOS_CATEGORIA } } },
        },
      }),
      // Con una sola, el detalle repetiría el total.
      sucursales.length > 1
        ? db.$queryRaw<FilaDeSucursal[]>(Prisma.sql`
            SELECT s.producto_id AS productoId, s.sucursal_id AS sucursalId,
              s.cantidad, s.stock_minimo AS minimo, s.stock_maximo AS maximo,
              ${A_REPONER} AS reponer, ${NIVEL_SUCURSAL} AS nivel, s.ubicacion
            FROM stock s
            WHERE s.negocio_id = ${negocioId}
              AND s.producto_id IN (${Prisma.join(ids)})
              AND s.sucursal_id IN (${Prisma.join(sucursales.map((s) => s.id))})
              ${soloCritico ? Prisma.sql`AND ${NIVEL_SUCURSAL} <> 'normal'` : Prisma.empty}`)
        : [],
      buscarPorLlegar(
        db,
        negocioId,
        ids,
        sucursales.map((s) => s.id),
      ),
      buscarReservado(
        db,
        negocioId,
        ids,
        sucursales.map((s) => s.id),
      ),
    ]);
    const porLlegar = (cuales: (entrega: EnCamino) => boolean) =>
      resumirPorLlegar(enCamino.filter(cuales));
    const porId = new Map(productos.map((p) => [p.id, p]));

    return filas.flatMap(({ id, ...cantidades }) => {
      const producto = porId.get(id);
      if (!producto) return [];
      const { productoPadre, categoria, ...datos } = producto;
      return {
        ...datos,
        categoria: productoPadre ? productoPadre.categoria : categoria,
        ...cantidades,
        ...conDisponible(
          cantidades.cantidad,
          reservas.filter((r) => r.productoId === id),
        ),
        // Aparte del stock, hasta que se recibe (HU-02-41). null = nada en camino.
        porLlegar: porLlegar((e) => e.productoId === id),
        // En el orden del selector: la principal primero.
        sucursales: sucursales.flatMap((sucursal) =>
          porSucursal
            .filter((s) => s.productoId === id && s.sucursalId === sucursal.id)
            .map((s) => ({
              id: sucursal.id,
              nombre: sucursal.nombre,
              cantidad: s.cantidad,
              ...conDisponible(
                s.cantidad,
                reservas.filter(
                  (r) => r.productoId === id && r.sucursalId === sucursal.id,
                ),
              ),
              minimo: s.minimo,
              maximo: s.maximo,
              reponer: s.reponer,
              nivel: s.nivel,
              ubicacion: s.ubicacion,
              porLlegar: porLlegar(
                (e) => e.productoId === id && e.sucursalId === sucursal.id,
              ),
            })),
        ),
      };
    });
  }
}
