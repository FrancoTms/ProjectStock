import { z } from 'zod'
import {
  aCodigosEditados,
  type CodigosEditados,
  errorDeCodigos,
  SIN_CODIGOS,
} from '@/lib/codigos-barras'
import { leerImporte } from '@/lib/importes'
import { MAXIMO_MARCA } from '@/lib/marcas'
import { aTextoMargen, leerMargen, margenDe } from '@/lib/precios'
import { ALICUOTAS_IVA, CODIGOS_UNIDAD, type ProductoEditable } from '@/lib/productos'
import {
  atributoVacio,
  combinacionesDe,
  datosDe,
  nombreVariante,
  type Variantes,
} from '@/lib/variantes'

// El formulario del alta y de la edición: los mismos datos y las mismas validaciones.

const IMPORTE_INVALIDO = 'Ingresá un importe desde 0, por ejemplo 1500 o 1500,50'
const esImporte = (texto: string) => leerImporte(texto) !== null

// Los importes se editan como texto, para aceptar la coma decimal.
export const productoSchema = z.object({
  nombre: z
    .string()
    .trim()
    .min(1, 'Ingresá el nombre del producto')
    .max(150, 'El nombre no puede superar los 150 caracteres'),
  unidadMedida: z.enum(CODIGOS_UNIDAD),
  precioVenta: z
    .string()
    .trim()
    .min(1, 'Ingresá el precio de venta')
    .refine((texto) => !texto || esImporte(texto), IMPORTE_INVALIDO),
  sku: z.string().trim().max(50, 'El SKU no puede superar los 50 caracteres'),
  codigosBarras: z.custom<CodigosEditados>().superRefine((codigos, ctx) => {
    const message = errorDeCodigos(codigos)
    if (message) ctx.addIssue({ code: 'custom', message })
  }),
  descripcion: z.string().trim().max(1000, 'La descripción no puede superar los 1000 caracteres'),
  // "" = sin categoría.
  categoriaId: z.string(),
  // El nombre. "" = sin marca.
  marca: z
    .string()
    .trim()
    .max(MAXIMO_MARCA, `La marca no puede superar los ${MAXIMO_MARCA} caracteres`),
  precioCosto: z
    .string()
    .trim()
    .refine((texto) => !texto || esImporte(texto), IMPORTE_INVALIDO),
  // No se guarda: sale del costo y del precio, o sirve para calcular el precio.
  margen: z
    .string()
    .trim()
    .refine(
      (texto) => !texto || leerMargen(texto) !== null,
      'Ingresá un porcentaje desde -100, por ejemplo 50 o 33,5',
    ),
  // "" = sin indicar.
  alicuotaIva: z.enum(['', ...ALICUOTAS_IVA]),
  // HU-02-39.
  controlaVencimiento: z.boolean(),
})

export type ProductoForm = z.infer<typeof productoSchema>

export const PRODUCTO_VACIO: ProductoForm = {
  nombre: '',
  unidadMedida: 'UNIDAD',
  precioVenta: '',
  sku: '',
  codigosBarras: SIN_CODIGOS,
  descripcion: '',
  categoriaId: '',
  marca: '',
  precioCosto: '',
  margen: '',
  alicuotaIva: '21',
  controlaVencimiento: false,
}

export const aAlicuota = (valor: string | number | null) =>
  ALICUOTAS_IVA.find((alicuota) => valor !== null && Number(alicuota) === Number(valor)) ?? ''

// Los que son iguales en los dos pedidos.
export const aDatos = ({
  nombre,
  unidadMedida,
  precioVenta,
  sku,
  descripcion,
  categoriaId,
  marca,
  alicuotaIva,
  controlaVencimiento,
}: ProductoForm) => ({
  nombre,
  unidadMedida,
  precioVenta: leerImporte(precioVenta) ?? 0,
  sku,
  descripcion,
  categoriaId,
  marca,
  alicuotaIva: alicuotaIva ? Number(alicuotaIva) : null,
  controlaVencimiento,
})

// Para editar uno que ya está guardado: "1500" o "1500,50". Sin cargar, vacío.
export const aTextoImporte = (importe: string | null | undefined) =>
  importe ? Number(importe).toFixed(2).replace(/\.00$/, '').replace('.', ',') : ''

export const aFormulario = (producto: ProductoEditable): ProductoForm => ({
  nombre: producto.nombre,
  unidadMedida: producto.unidadMedida,
  precioVenta: aTextoImporte(producto.precioVenta),
  sku: producto.sku,
  codigosBarras: aCodigosEditados(producto.codigosBarras),
  descripcion: producto.descripcion ?? '',
  categoriaId: producto.categoria?.id ?? '',
  marca: producto.marca?.nombre ?? '',
  precioCosto: aTextoImporte(producto.precioCosto),
  margen: aTextoMargen(
    margenDe(Number(producto.precioVenta), Number(producto.precioCosto ?? 0)),
  ),
  alicuotaIva: aAlicuota(producto.alicuotaIva),
  controlaVencimiento: producto.controlaVencimiento,
})

// Para dar de alta uno parecido (HU-02-14): los mismos datos, sin lo que lo identifica.
export const aDuplicado = (producto: ProductoEditable): ProductoForm => ({
  ...aFormulario(producto),
  sku: '',
  codigosBarras: SIN_CODIGOS,
})

// Las variantes de un duplicado: las mismas combinaciones y sus precios propios, sin SKU
// ni códigos de barras. null = producto simple.
export function aVariantesDuplicadas({
  conVariantes,
  atributos,
  variantes,
}: ProductoEditable): Variantes | null {
  if (!conVariantes) return null
  const copia: Variantes = {
    atributos: atributos.map((nombre, i) => ({
      ...atributoVacio(nombre),
      valores: [...new Set(variantes.map((v) => v.valores[i]))],
    })),
    datos: {},
  }
  const originales = new Map(variantes.map((v) => [nombreVariante(v.valores), v]))
  for (const valores of combinacionesDe(copia)) {
    const original = originales.get(nombreVariante(valores))
    copia.datos[nombreVariante(valores)] = {
      ...datosDe(copia, valores),
      // Las que el original no vende quedan sin marcar.
      incluida: !!original,
      precioVenta: original?.precioPropio ? aTextoImporte(original.precioVenta) : '',
    }
  }
  return copia
}
