import { isAxiosError } from 'axios'
import type { NuevasVariantes } from '@/lib/variantes'

// Las mismas unidades que el backend (HU-02-08). por: "precio por kg".
export const UNIDADES = {
  UNIDAD: { nombre: 'Unidad', grupo: 'Por unidad', por: 'unidad' },
  KG: { nombre: 'Kilogramo (kg)', grupo: 'Por peso', por: 'kg' },
  G: { nombre: 'Gramo (g)', grupo: 'Por peso', por: 'g' },
  LITRO: { nombre: 'Litro (l)', grupo: 'Por volumen', por: 'litro' },
  ML: { nombre: 'Mililitro (ml)', grupo: 'Por volumen', por: 'ml' },
  METRO: { nombre: 'Metro (m)', grupo: 'Por longitud', por: 'metro' },
} as const

export type UnidadMedida = keyof typeof UNIDADES

export const CODIGOS_UNIDAD = Object.keys(UNIDADES) as UnidadMedida[]

const ABREVIATURAS: Record<Exclude<UnidadMedida, 'UNIDAD'>, string> = {
  KG: 'kg',
  G: 'g',
  LITRO: 'l',
  ML: 'ml',
  METRO: 'm',
}

const cantidades = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 3 })

// Toda cantidad de un producto se muestra con su unidad: "3 unidades", "0,5 kg".
// Llega como texto (Decimal).
export function formatearCantidad(cantidad: string | number, unidad: UnidadMedida) {
  const numero = Number(cantidad)
  const texto = cantidades.format(numero)
  if (unidad === 'UNIDAD') return `${texto} ${numero === 1 ? 'unidad' : 'unidades'}`
  return `${texto} ${ABREVIATURAS[unidad]}`
}

export const ALICUOTAS_IVA = ['0', '2.5', '5', '10.5', '21', '27'] as const

export type NuevoProducto = {
  nombre: string
  unidadMedida: UnidadMedida
  precioVenta: number
  // Vacío = lo genera el sistema.
  sku: string
  codigoBarras: string
  descripcion: string
  precioCosto: number | null
  alicuotaIva: number | null
  // null = producto simple.
  variantes: NuevasVariantes | null
}

export type ProductoCreado = {
  id: string
  sku: string
  nombre: string
  unidadMedida: UnidadMedida
  variantes: { id: string; variante: string; sku: string }[]
}

const CAMPO_REPETIDO: Record<string, 'sku' | 'codigoBarras'> = {
  SKU_REPETIDO: 'sku',
  CODIGO_BARRAS_REPETIDO: 'codigoBarras',
}

// El campo que rechazó el backend porque ya lo usa otro producto. combinacion: la
// posición de la variante en el pedido, si es de una.
export function campoRepetido(error: unknown) {
  if (!isAxiosError<{ codigo?: string; combinacion?: number }>(error)) return undefined
  const { codigo = '', combinacion } = error.response?.data ?? {}
  const campo = CAMPO_REPETIDO[codigo]
  return campo && { campo, combinacion }
}
