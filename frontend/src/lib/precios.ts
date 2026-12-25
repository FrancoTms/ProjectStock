import { leerImporte } from '@/lib/importes'

// Costo, margen y precio de venta (HU-02-11), con las mismas reglas que el backend
// (backend/src/productos/precios.ts): el costo y el precio van los dos con IVA incluido.

const porcentajes = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 })
export const porcentaje = (valor: string | number) => `${porcentajes.format(Number(valor))} %`

// En centavos y en centésimos de punto, para no arrastrar decimales.
const aEntero = (valor: number) => Math.round(valor * 100)
const redondear = (valor: number) => Math.sign(valor) * Math.round(Math.abs(valor))

// Porcentaje sobre el costo, con un decimal. null = sin costo cargado, o en 0.
export const margenDe = (precio: number, costo: number | null) =>
  costo ? redondear(((aEntero(precio) - aEntero(costo)) * 1000) / aEntero(costo)) / 10 : null

// Cuánto subió o bajó un importe, en porcentaje. null = antes no tenía, o era 0.
export const variacion = (antes: number | null, despues: number) => margenDe(despues, antes)

export const precioConMargen = (costo: number, margen: number) =>
  Math.round((aEntero(costo) * (10_000 + aEntero(margen))) / 10_000) / 100

// Lee un margen escrito a mano: "50", "33,5" o "-10 %". Con menos de -100 el precio
// sería negativo. null = no es válido.
export function leerMargen(texto: string): number | null {
  const [, signo, numero] = /^(-?)(.*?)%?$/.exec(texto.replace(/\s/g, '')) ?? []
  const valor = leerImporte(numero ?? '')
  if (valor === null || (signo && valor > 100)) return null
  return signo ? -valor : valor
}

export const aTextoMargen = (margen: number | null) =>
  margen === null ? '' : String(margen).replace('.', ',')
