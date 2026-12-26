import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { type Columna, crearExcel } from '../archivos/excel.js';
import { nombreCompletoCategoria } from '../categorias/categorias.js';
import { Prisma, type UnidadMedida } from '../generated/prisma/client.js';
import { PermisosService } from '../permisos/permisos.service.js';
import { ControlPlanService } from '../planes/control-plan.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { enCategoria } from '../productos/busqueda.js';
import {
  ABREVIATURAS,
  errorDeCantidad,
  textoCantidad,
} from '../productos/unidades.js';
import { conVariante } from '../productos/variantes.js';
import { AccesoSucursalesService } from '../sucursales/acceso-sucursales.service.js';
import {
  type ExportarReposicionDto,
  type FiltrosReposicionDto,
  MAXIMO_RENGLONES,
} from './dto/reposicion.dto.js';
import { type Nivel, nivelDe, OBJETIVO, URGENCIA } from './niveles.js';
import { buscarPorLlegar, resumirPorLlegar } from './por-llegar.js';

// Un producto o una variante en una sucursal.
type Fila = {
  productoId: string;
  sucursalId: string;
  // El que se abre: en una variante, el del que la agrupa.
  abreId: string;
  nombre: string;
  variante: string | null;
  sku: string;
  unidadMedida: UnidadMedida;
  categoriaId: string | null;
  categoria: string | null;
  categoriaPadre: string | null;
  marcaId: string | null;
  marca: string | null;
  cantidad: Prisma.Decimal;
  minimo: Prisma.Decimal | null;
  maximo: Prisma.Decimal | null;
  nivel: Nivel;
};
type FilaAReponer = Fila & { objetivo: Prisma.Decimal };
type Excedente = {
  productoId: string;
  sucursalId: string;
  sobra: Prisma.Decimal;
};
type Sucursal = { id: string; nombre: string; soloConsulta: boolean };

const NIVEL = nivelDe(Prisma.sql`s.cantidad`, Prisma.sql`s.stock_minimo`);

const COLUMNAS = Prisma.sql`
  s.producto_id AS productoId, s.sucursal_id AS sucursalId, p.id AS abreId,
  v.nombre, v.variante, v.sku, v.unidad_medida AS unidadMedida,
  c.id AS categoriaId, c.nombre AS categoria, cp.nombre AS categoriaPadre,
  m.id AS marcaId, m.nombre AS marca,
  s.cantidad, s.stock_minimo AS minimo, s.stock_maximo AS maximo,
  ${NIVEL} AS nivel`;

// v: el que se vende; p: el que tiene la categoría y la marca.
const DESDE = Prisma.sql`
  FROM stock s
  JOIN productos v ON v.id = s.producto_id
  JOIN productos p ON p.id = COALESCE(v.producto_padre_id, v.id)
  LEFT JOIN categorias c ON c.id = p.categoria_id
  LEFT JOIN categorias cp ON cp.id = c.categoria_padre_id
  LEFT JOIN marcas m ON m.id = p.marca_id`;

const clave = (f: { productoId: string; sucursalId: string }) =>
  `${f.productoId} ${f.sucursalId}`;

function agruparPor<T>(lista: T[], claveDe: (elemento: T) => string) {
  const grupos = new Map<string, T[]>();
  for (const elemento of lista) {
    const suyos = grupos.get(claveDe(elemento));
    if (suyos) suyos.push(elemento);
    else grupos.set(claveDe(elemento), [elemento]);
  }
  return grupos;
}

const nombreCategoria = ({ categoria, categoriaPadre }: Fila) =>
  categoria === null
    ? null
    : nombreCompletoCategoria({
        nombre: categoria,
        categoriaPadre: categoriaPadre ? { nombre: categoriaPadre } : null,
      });

// Sugerencia de reposición (HU-02-38). Son reglas fijas: cuánto falta para llegar al
// objetivo de cada sucursal, sin contar lo que ya está en camino.
@Injectable()
export class ReposicionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly acceso: AccesoSucursalesService,
    private readonly permisos: PermisosService,
    private readonly control: ControlPlanService,
  ) {}

  // Primero lo más urgente, como en Stock crítico.
  async sugerir(
    negocioId: string,
    usuarioId: string,
    { categoria, marca }: FiltrosReposicionDto,
  ) {
    const db = this.prisma.deEmpresa(negocioId);
    const { sucursal, disponibles } = await this.acceso.activa(usuarioId);
    const ids = sucursal ? [sucursal.id] : disponibles.map((s) => s.id);
    const filtros = [
      Prisma.sql`s.negocio_id = ${negocioId}`,
      // '' = en ninguna: todavía no le asignaron sucursales.
      Prisma.sql`s.sucursal_id IN (${Prisma.join(ids.length ? ids : [''])})`,
      Prisma.sql`v.activo = true`,
      Prisma.sql`${NIVEL} <> 'normal'`,
    ];
    if (categoria) filtros.push(enCategoria(negocioId, categoria));
    if (marca) filtros.push(Prisma.sql`p.marca_id = ${marca}`);
    const donde = Prisma.join(filtros, ' AND ');

    const [filas, [{ sinLimites }], enCamino] = await Promise.all([
      db.$queryRaw<FilaAReponer[]>(Prisma.sql`
        SELECT ${COLUMNAS}, ${OBJETIVO} AS objetivo
        ${DESDE}
        WHERE ${donde} AND ${OBJETIVO} > s.cantidad
        ORDER BY ${URGENCIA}, p.nombre, p.id, v.orden_variante, v.id, s.sucursal_id`),
      db.$queryRaw<{ sinLimites: bigint }[]>(Prisma.sql`
        SELECT COUNT(DISTINCT s.producto_id) AS sinLimites
        ${DESDE}
        WHERE ${donde} AND ${OBJETIVO} IS NULL`),
      buscarPorLlegar(db, negocioId, null, ids),
    ]);

    const entregas = agruparPor(enCamino, clave);
    const faltantes = filas.flatMap(({ objetivo, ...fila }) => {
      const porLlegar = resumirPorLlegar(entregas.get(clave(fila)) ?? []);
      const sugerida = objetivo
        .minus(fila.cantidad)
        .minus(porLlegar?.cantidad ?? 0);
      return sugerida.gt(0) ? { ...fila, porLlegar, sugerida } : [];
    });
    const lista = faltantes.slice(0, MAXIMO_RENGLONES);
    const traer = await this.desdeOtras(
      negocioId,
      usuarioId,
      disponibles,
      lista,
    );
    const nombres = new Map(disponibles.map((s) => [s.id, s.nombre]));
    const conFalta = new Set(faltantes.map(clave));

    return {
      productos: lista.map((f) => ({
        productoId: f.productoId,
        sucursalId: f.sucursalId,
        sucursal: nombres.get(f.sucursalId) ?? '',
        producto: {
          id: f.abreId,
          nombre: f.nombre,
          variante: f.variante,
          sku: f.sku,
          unidadMedida: f.unidadMedida,
        },
        // null = sin categoría o sin marca.
        categoria: f.categoriaId && {
          id: f.categoriaId,
          nombre: nombreCategoria(f),
        },
        marca: f.marcaId && { id: f.marcaId, nombre: f.marca },
        cantidad: f.cantidad,
        minimo: f.minimo,
        maximo: f.maximo,
        nivel: f.nivel,
        porLlegar: f.porLlegar,
        // Todo lo que falta, incluido lo que se puede traer de otra sucursal.
        sugerida: f.sugerida,
        traer: traer.get(clave(f)) ?? [],
      })),
      // Si son más que los de la lista, quedaron afuera los menos urgentes.
      total: faltantes.length,
      // Los que no hay que pedir, porque alcanza con lo que está en camino.
      cubiertos: new Set(
        filas.filter((f) => !conFalta.has(clave(f))).map((f) => f.productoId),
      ).size,
      // Sin stock y sin mínimo ni máximo: no se puede saber cuánto pedir.
      sinLimites: Number(sinLimites),
    };
  }

  // De qué otra sucursal se puede traer lo que falta: lo que tiene por encima de su propio
  // objetivo. Lo que sobra en una se reparte una sola vez, primero a lo más urgente.
  private async desdeOtras(
    negocioId: string,
    usuarioId: string,
    disponibles: Sucursal[],
    lista: (Fila & { sugerida: Prisma.Decimal })[],
  ) {
    const reparto = new Map<
      string,
      { sucursalId: string; sucursal: string; cantidad: Prisma.Decimal }[]
    >();
    // En las que quedaron en solo consulta no se puede enviar ni recibir.
    const operables = disponibles.filter((s) => !s.soloConsulta);
    if (!lista.length || operables.length < 2) return reparto;
    const [{ permisos }, incluida] = await Promise.all([
      this.permisos.delUsuario(usuarioId),
      this.control.incluyeFuncion(negocioId, 'TRANSFERENCIAS'),
    ]);
    if (!incluida || !permisos.includes('stock.transferir')) return reparto;

    const nombres = new Map(operables.map((s) => [s.id, s.nombre]));
    const excedentes = await this.prisma.deEmpresa(negocioId).$queryRaw<
      Excedente[]
    >(Prisma.sql`
        SELECT s.producto_id AS productoId, s.sucursal_id AS sucursalId,
          s.cantidad - ${OBJETIVO} AS sobra
        FROM stock s
        WHERE s.negocio_id = ${negocioId}
          AND s.producto_id IN (${Prisma.join([...new Set(lista.map((f) => f.productoId))])})
          AND s.sucursal_id IN (${Prisma.join([...nombres.keys()])})
          AND s.cantidad > 0 AND s.cantidad > ${OBJETIVO}
        ORDER BY sobra DESC, s.sucursal_id`);
    const porProducto = agruparPor(excedentes, (e) => e.productoId);

    for (const fila of lista) {
      if (!nombres.has(fila.sucursalId)) continue;
      let falta = fila.sugerida;
      const suyo = [];
      for (const excedente of porProducto.get(fila.productoId) ?? []) {
        const cantidad = Prisma.Decimal.min(falta, excedente.sobra);
        if (cantidad.lte(0)) continue;
        excedente.sobra = excedente.sobra.minus(cantidad);
        falta = falta.minus(cantidad);
        suyo.push({
          sucursalId: excedente.sucursalId,
          sucursal: nombres.get(excedente.sucursalId)!,
          cantidad,
        });
      }
      if (suyo.length) reparto.set(clave(fila), suyo);
    }
    return reparto;
  }

  // La lista como quedó en la pantalla, con el stock de ahora.
  async exportar(
    negocioId: string,
    usuarioId: string,
    renglones: ExportarReposicionDto['productos'],
  ) {
    const db = this.prisma.deEmpresa(negocioId);
    const usadas = new Set(
      renglones.flatMap((r) => [
        r.sucursalId,
        ...(r.traer ?? []).map((t) => t.sucursalId),
      ]),
    );
    for (const id of usadas) await this.acceso.exigir(usuarioId, id);
    const disponibles = await this.acceso.disponibles(usuarioId);
    const nombres = new Map(disponibles.map((s) => [s.id, s.nombre]));
    const sucursalIds = [...new Set(renglones.map((r) => r.sucursalId))];

    const [{ zonaHoraria }, encontradas, enCamino] = await Promise.all([
      db.negocio.findFirstOrThrow({ select: { zonaHoraria: true } }),
      db.$queryRaw<Fila[]>(Prisma.sql`
        SELECT ${COLUMNAS}
        ${DESDE}
        WHERE s.negocio_id = ${negocioId} AND v.activo = true
          AND s.producto_id IN (${Prisma.join(renglones.map((r) => r.productoId))})
          AND s.sucursal_id IN (${Prisma.join(sucursalIds)})`),
      buscarPorLlegar(db, negocioId, null, sucursalIds),
    ]);
    const porClave = new Map(encontradas.map((f) => [clave(f), f]));
    const entregas = agruparPor(enCamino, clave);
    const filas = renglones.map(({ comprar, traer, ...renglon }) => {
      const fila = porClave.get(clave(renglon));
      if (!fila) {
        throw new ConflictException(
          'Alguno de los productos de la lista ya no está disponible: volvé a generarla',
        );
      }
      const desde = traer ?? [];
      for (const cantidad of [comprar, ...desde.map((t) => t.cantidad)]) {
        const error = errorDeCantidad(fila.unidadMedida, cantidad);
        if (error) {
          throw new BadRequestException(`${conVariante(fila)}: ${error}`);
        }
      }
      return {
        ...fila,
        comprar,
        porLlegar: resumirPorLlegar(entregas.get(clave(fila)) ?? []),
        traer: desde
          .map(
            (t) =>
              `${textoCantidad(t.cantidad)} de ${nombres.get(t.sucursalId)}`,
          )
          .join(', '),
      };
    });

    const columnas: Columna<(typeof filas)[number]>[] = [
      { titulo: 'Producto', ancho: 36, valor: conVariante },
      { titulo: 'SKU', ancho: 18, valor: (f) => f.sku },
      { titulo: 'Categoría', ancho: 26, valor: nombreCategoria },
      { titulo: 'Marca', ancho: 18, valor: (f) => f.marca },
    ];
    // Con una sola no hace falta aclarar cuál es.
    if (disponibles.length > 1) {
      columnas.push({
        titulo: 'Sucursal',
        ancho: 20,
        valor: (f) => nombres.get(f.sucursalId) ?? null,
      });
    }
    columnas.push(
      { titulo: 'Comprar', ancho: 11, valor: (f) => f.comprar },
      {
        titulo: 'Unidad',
        ancho: 9,
        valor: (f) => ABREVIATURAS[f.unidadMedida],
      },
    );
    if (filas.some((f) => f.traer)) {
      columnas.push({
        titulo: 'Traer de otra sucursal',
        ancho: 30,
        valor: (f) => f.traer || null,
      });
    }
    columnas.push(
      { titulo: 'Stock', ancho: 11, valor: (f) => Number(f.cantidad) },
      {
        titulo: 'Mínimo',
        ancho: 11,
        valor: (f) => f.minimo && Number(f.minimo),
      },
      {
        titulo: 'Máximo',
        ancho: 11,
        valor: (f) => f.maximo && Number(f.maximo),
      },
      {
        titulo: 'Por llegar',
        ancho: 11,
        valor: (f) => f.porLlegar && Number(f.porLlegar.cantidad),
      },
    );
    return crearExcel('Reposición', zonaHoraria, columnas, filas);
  }
}
