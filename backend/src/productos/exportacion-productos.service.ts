import { BadRequestException, Injectable } from '@nestjs/common';
import { crearCsv } from '../archivos/csv.js';
import { type Columna, crearExcel } from '../archivos/excel.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PermisosService } from '../permisos/permisos.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AccesoSucursalesService } from '../sucursales/acceso-sucursales.service.js';
import type { FormatoExportacion } from './dto/exportar-productos.dto.js';
import type { ListarProductosDto } from './dto/listar-productos.dto.js';
import {
  type Columna as ColumnaPlantilla,
  COLUMNAS,
  COMO_TEXTO,
  ESTADO,
  LISTA_COLUMNAS,
  STOCK_ACTUAL,
  stockEn,
} from './importacion/columnas.js';
import { nombreDeUnidad } from './importacion/leer-archivo.js';
import { ListadoProductosService } from './listado-productos.service.js';
import { conVariante } from './variantes.js';

// Más que esto no se arma en un pedido.
const MAXIMO_FILAS = 20_000;

const TANDA = 1000;

// No hay fechas que pasar a la hora de la empresa.
const ZONA = 'UTC';

// Lo que tiene cada variante, además de cada producto.
const propios = (sucursalIds: string[]) =>
  ({
    sku: true,
    nombre: true,
    variante: true,
    unidadMedida: true,
    precioVenta: true,
    precioCosto: true,
    alicuotaIva: true,
    activo: true,
    // Sin los de las presentaciones: al importarlos pasarían a ser del producto suelto.
    codigosBarras: {
      where: { presentacionId: null },
      select: { codigo: true },
      orderBy: { codigo: 'asc' },
    },
    stock: {
      where: { sucursalId: { in: sucursalIds } },
      select: { sucursalId: true, cantidad: true },
    },
  }) satisfies Prisma.ProductoSelect;

const datos = (sucursalIds: string[]) =>
  ({
    ...propios(sucursalIds),
    id: true,
    conVariantes: true,
    descripcion: true,
    categoria: {
      select: { nombre: true, categoriaPadre: { select: { nombre: true } } },
    },
    marca: { select: { nombre: true } },
    variantes: {
      orderBy: { ordenVariante: 'asc' },
      select: propios(sucursalIds),
    },
  }) satisfies Prisma.ProductoSelect;

type Producto = Prisma.ProductoGetPayload<{ select: ReturnType<typeof datos> }>;

// Lo que se vende: un producto simple o una variante, con lo que toma del que la agrupa.
type Fila = Producto['variantes'][number] &
  Pick<Producto, 'descripcion' | 'categoria' | 'marca'>;

type Valor = string | number | null;

// Exportación del catálogo y el stock (HU-02-16). Lleva las columnas de la plantilla de
// importación, así se puede corregir en la planilla y volver a subir.
@Injectable()
export class ExportacionProductosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permisos: PermisosService,
    private readonly acceso: AccesoSucursalesService,
    private readonly listado: ListadoProductosService,
  ) {}

  // Los que muestra el listado con esos filtros. El stock va separado por sucursal, en
  // todas las que puede ver, aunque arriba haya una elegida.
  async exportar(
    negocioId: string,
    usuarioId: string,
    filtros: ListarProductosDto,
    formato: FormatoExportacion,
  ) {
    const { columnas, filas } = await this.tabla(negocioId, usuarioId, filtros);
    return formato === 'csv'
      ? crearCsv(ZONA, columnas, filas)
      : crearExcel('Productos', ZONA, columnas, filas);
  }

  // Lo mismo sin armar el archivo, para incluirlo en otro (HU-01-33).
  async tabla(
    negocioId: string,
    usuarioId: string,
    filtros: ListarProductosDto,
  ) {
    const { permisos } = await this.permisos.delUsuario(usuarioId);
    const sucursales = permisos.includes('stock.ver')
      ? await this.acceso.disponibles(usuarioId)
      : [];
    const ids = await this.listado.idsFiltrados(
      negocioId,
      usuarioId,
      filtros,
      MAXIMO_FILAS + 1,
    );
    const filas = await this.leer(
      negocioId,
      ids,
      sucursales.map((s) => s.id),
    );
    const columnas = [
      ...columnasDePlantilla(permisos.includes('costos.ver')),
      ...columnasDeStock(sucursales),
      // Con los activos solos, repetiría lo mismo en todas las filas.
      ...(filtros.estado && filtros.estado !== 'activos'
        ? [COLUMNA_ESTADO]
        : []),
    ];
    return { columnas, filas };
  }

  private async leer(negocioId: string, ids: string[], sucursalIds: string[]) {
    const db = this.prisma.deEmpresa(negocioId);
    const filas: Fila[] = [];
    exigirQueEntren(ids.length);
    for (let i = 0; i < ids.length; i += TANDA) {
      const tanda = ids.slice(i, i + TANDA);
      const productos = await db.producto.findMany({
        where: { id: { in: tanda } },
        select: datos(sucursalIds),
      });
      const porId = new Map(productos.map((p) => [p.id, p]));
      for (const id of tanda) {
        const producto = porId.get(id);
        if (producto) filas.push(...filasDe(producto));
      }
      exigirQueEntren(filas.length);
    }
    return filas;
  }
}

function exigirQueEntren(filas: number) {
  if (filas <= MAXIMO_FILAS) return;
  throw new BadRequestException(
    `Son más de ${MAXIMO_FILAS.toLocaleString('es-AR')} productos: filtrá por categoría o por marca para exportarlos en partes`,
  );
}

// El que agrupa variantes no se vende ni tiene stock: van ellas, una por fila.
function filasDe(producto: Producto): Fila[] {
  const { descripcion, categoria, marca, variantes } = producto;
  return (producto.conVariantes ? variantes : [producto]).map((vendible) => ({
    ...vendible,
    descripcion,
    categoria,
    marca,
  }));
}

const VALORES: Record<
  Exclude<ColumnaPlantilla, 'stockInicial'>,
  (fila: Fila) => Valor
> = {
  nombre: conVariante,
  unidadMedida: (f) => nombreDeUnidad(f.unidadMedida),
  precioVenta: (f) => Number(f.precioVenta),
  sku: (f) => f.sku,
  codigosBarras: (f) => f.codigosBarras.map((c) => c.codigo).join(', ') || null,
  descripcion: (f) => f.descripcion,
  categoria: ({ categoria }) =>
    categoria && (categoria.categoriaPadre ?? categoria).nombre,
  subcategoria: ({ categoria }) =>
    categoria?.categoriaPadre ? categoria.nombre : null,
  marca: (f) => f.marca?.nombre ?? null,
  precioCosto: (f) => f.precioCosto && Number(f.precioCosto),
  alicuotaIva: (f) => f.alicuotaIva && Number(f.alicuotaIva),
};

const columnasDePlantilla = (verCostos: boolean) =>
  LISTA_COLUMNAS.flatMap((columna): Columna<Fila, Valor>[] => {
    if (columna === 'stockInicial') return [];
    if (columna === 'precioCosto' && !verCostos) return [];
    return [
      {
        titulo: COLUMNAS[columna].titulo,
        ancho: COLUMNAS[columna].ancho,
        comoTexto: COMO_TEXTO.includes(columna),
        valor: VALORES[columna],
      },
    ];
  });

const columnasDeStock = (sucursales: { id: string; nombre: string }[]) =>
  sucursales.map(({ id, nombre }): Columna<Fila, Valor> => {
    // Con una sola no hace falta aclarar cuál es.
    const titulo = sucursales.length > 1 ? stockEn(nombre) : STOCK_ACTUAL;
    return {
      titulo,
      ancho: Math.max(13, titulo.length + 2),
      valor: ({ stock }) =>
        Number(stock.find((s) => s.sucursalId === id)?.cantidad ?? 0),
    };
  });

const COLUMNA_ESTADO: Columna<Fila, Valor> = {
  titulo: ESTADO,
  ancho: 10,
  valor: (f) => (f.activo ? 'Activo' : 'Inactivo'),
};
