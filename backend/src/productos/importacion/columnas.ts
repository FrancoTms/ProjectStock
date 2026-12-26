import type { Celda } from '../../archivos/planillas.js';
import { clave } from '../variantes.js';

// Las columnas de la plantilla (HU-02-15), en su orden. Los títulos se reconocen sin
// distinguir mayúsculas, tildes ni símbolos, y también con los de `otros`.
export const COLUMNAS = {
  nombre: {
    titulo: 'Nombre',
    otros: ['Producto', 'Nombre del producto', 'Artículo'],
    ancho: 36,
    obligatoria: true,
    ayuda: 'Hasta 150 caracteres.',
    ejemplo: 'Yerba mate suave',
  },
  unidadMedida: {
    titulo: 'Unidad de medida',
    otros: ['Unidad'],
    ancho: 18,
    obligatoria: true,
    ayuda: 'unidad, kg, g, litro, ml o metro.',
    ejemplo: 'unidad',
  },
  precioVenta: {
    titulo: 'Precio de venta',
    otros: ['Precio', 'Precio venta'],
    ancho: 16,
    obligatoria: true,
    ayuda: 'Con IVA incluido y hasta dos decimales.',
    ejemplo: '4350,50',
  },
  sku: {
    titulo: 'SKU',
    otros: ['Código', 'Código interno'],
    ancho: 18,
    obligatoria: false,
    ayuda:
      'Tu código para el producto. No se puede repetir. Si lo dejás vacío, el sistema genera uno.',
    ejemplo: 'YER-500',
  },
  codigosBarras: {
    titulo: 'Códigos de barras',
    otros: ['Código de barras', 'Código barras', 'EAN'],
    ancho: 24,
    obligatoria: false,
    ayuda: 'Si tiene más de uno, separalos con una coma.',
    ejemplo: '7791234567898',
  },
  descripcion: {
    titulo: 'Descripción',
    otros: ['Detalle'],
    ancho: 36,
    obligatoria: false,
    ayuda: 'Hasta 1000 caracteres.',
    ejemplo: 'Paquete de 500 g',
  },
  categoria: {
    titulo: 'Categoría',
    otros: ['Rubro'],
    ancho: 20,
    obligatoria: false,
    ayuda: 'Si todavía no existe, se crea al importar.',
    ejemplo: 'Almacén',
  },
  subcategoria: {
    titulo: 'Subcategoría',
    otros: ['Subrubro'],
    ancho: 20,
    obligatoria: false,
    ayuda: 'Va junto con la categoría.',
    ejemplo: 'Infusiones',
  },
  marca: {
    titulo: 'Marca',
    otros: [],
    ancho: 18,
    obligatoria: false,
    ayuda: 'Si todavía no existe, se crea al importar.',
    ejemplo: 'La Merced',
  },
  precioCosto: {
    titulo: 'Costo',
    otros: ['Precio de costo', 'Precio costo'],
    ancho: 14,
    obligatoria: false,
    ayuda: 'Con IVA incluido, igual que el precio de venta.',
    ejemplo: '2900',
  },
  alicuotaIva: {
    titulo: 'IVA (%)',
    otros: ['Alícuota de IVA'],
    ancho: 9,
    obligatoria: false,
    ayuda: '0, 2,5, 5, 10,5, 21 o 27.',
    ejemplo: '21',
  },
  stockInicial: {
    titulo: 'Stock inicial',
    otros: ['Stock', 'Cantidad'],
    ancho: 13,
    obligatoria: false,
    ayuda:
      'Cuánto hay hoy en la sucursal que elijas al importar. Se carga solo si el producto todavía no tiene movimientos ahí.',
    ejemplo: '24',
  },
} as const satisfies Record<
  string,
  {
    titulo: string;
    otros: string[];
    // En caracteres.
    ancho: number;
    // En un producto nuevo. En uno que ya existe, vacía = no se cambia.
    obligatoria: boolean;
    ayuda: string;
    ejemplo: string;
  }
>;

export type Columna = keyof typeof COLUMNAS;

export const LISTA_COLUMNAS = Object.keys(COLUMNAS) as Columna[];

// Los que Excel puede arruinar si no van como texto.
export const COMO_TEXTO: Columna[] = ['sku', 'codigosBarras'];

// Las que suma el archivo de rechazadas: al volver a subirlo corregido no molestan.
export const FILA_ORIGINAL = 'Fila original';
export const MOTIVO = 'Motivo del rechazo';

// Las que suma la exportación (HU-02-16) y no se importan. El stock no va como "Stock
// inicial": es el de hoy, y al volver a subir el archivo se cargaría como si lo fuera.
export const ESTADO = 'Estado';
export const STOCK_ACTUAL = 'Stock actual';
const STOCK_EN = 'Stock en ';
export const stockEn = (sucursal: string) => `${STOCK_EN}${sucursal}`;

const claveTitulo = (titulo: string) =>
  clave(titulo).replace(/[^\p{L}\p{N}]/gu, '');

const POR_TITULO = new Map<string, Columna>(
  LISTA_COLUMNAS.flatMap((columna) => {
    const { titulo, otros } = COLUMNAS[columna];
    return [titulo, ...otros].map((t) => [claveTitulo(t), columna] as const);
  }),
);

const PROPIAS = [FILA_ORIGINAL, MOTIVO].map(claveTitulo);

export const columnaDe = (titulo: Celda) =>
  POR_TITULO.get(claveTitulo(String(titulo ?? '')));

export const esPropia = (titulo: Celda) =>
  PROPIAS.includes(claveTitulo(String(titulo ?? '')));

export const esSoloDeConsulta = (titulo: string) =>
  [ESTADO, STOCK_ACTUAL].some((t) => claveTitulo(t) === claveTitulo(titulo)) ||
  clave(titulo).startsWith(clave(STOCK_EN));
