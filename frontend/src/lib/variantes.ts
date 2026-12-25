import {
  type CodigosEditados,
  errorDeCodigos,
  listaDeCodigos,
  SIN_CODIGOS,
} from '@/lib/codigos-barras'
import { leerImporte } from '@/lib/importes'

// Los mismos topes que el backend (HU-02-17).
export const MAX_ATRIBUTOS = 3
export const MAX_VARIANTES = 200

// Solo sugerencias: el nombre del atributo es libre.
export const ATRIBUTOS_SUGERIDOS = ['Talle', 'Color', 'Número', 'Material', 'Sabor', 'Tamaño']

export type Atributo = { id: string; nombre: string; valores: string[] }

// Lo que se escribe de cada una. Vacío = el SKU lo genera el sistema y el precio es el
// del producto.
export type FilaVariante = {
  precioVenta: string
  sku: string
  codigosBarras: CodigosEditados
}

export type DatosVariante = FilaVariante & { incluida: boolean }

export type CampoVariante = keyof FilaVariante

// Los datos van por combinación: no se pierden al sumar o quitar un valor.
export type Variantes = { atributos: Atributo[]; datos: Record<string, DatosVariante> }

export type NuevasVariantes = {
  atributos: string[]
  combinaciones: {
    valores: string[]
    precioVenta: number | null
    sku: string
    codigosBarras: string[]
  }[]
}

export type ErroresVariantes = {
  general?: string
  // Por combinación (en la edición, por id) y campo.
  filas: Record<string, Partial<Record<CampoVariante, string>>>
}

export const SIN_ERRORES: ErroresVariantes = { filas: {} }

let ultimoId = 0
export const atributoVacio = (nombre = ''): Atributo => ({
  id: `atributo-${++ultimoId}`,
  nombre,
  valores: [],
})

const DATOS_VACIOS: DatosVariante = {
  incluida: true,
  precioVenta: '',
  sku: '',
  codigosBarras: SIN_CODIGOS,
}

// Como el backend: sin distinguir mayúsculas ni tildes.
const clave = (texto: string) => texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

const hayRepetidos = (textos: string[]) => new Set(textos.map(clave)).size < textos.length

// Suma los valores escritos ("S, M, L"), sin repetir los que ya están.
export function sumarValores(valores: string[], texto: string) {
  const nuevos = [...valores]
  for (const parte of texto.split(',')) {
    // La barra separa los atributos al mostrar la variante: adentro va sin espacios.
    const valor = parte
      .trim()
      .replace(/\s+/g, ' ')
      .replace(/ ?\/ ?/g, '/')
      .slice(0, 50)
    if (valor && !nuevos.some((otro) => clave(otro) === clave(valor))) nuevos.push(valor)
  }
  return nuevos
}

export const nombreVariante = (valores: string[]) => valores.join(' / ')

export const datosDe = ({ datos }: Variantes, valores: string[]) =>
  datos[nombreVariante(valores)] ?? DATOS_VACIOS

const conValores = ({ atributos }: Variantes) => atributos.filter((a) => a.valores.length > 0)

export const cuantasCombinaciones = (variantes: Variantes) =>
  conValores(variantes).reduce((total, { valores }) => total * valores.length, 1)

// Todas las posibles, en el orden en que se cargaron los valores. Si superan el tope
// no se arma ninguna: primero hay que quitar valores.
export const combinacionesDe = (variantes: Variantes) => {
  const atributos = conValores(variantes)
  if (!atributos.length || cuantasCombinaciones(variantes) > MAX_VARIANTES) return []
  return atributos.reduce<string[][]>(
    (previas, { valores }) => previas.flatMap((p) => valores.map((valor) => [...p, valor])),
    [[]],
  )
}

export const elegidasDe = (variantes: Variantes) =>
  combinacionesDe(variantes).filter((valores) => datosDe(variantes, valores).incluida)

function errorGeneral(variantes: Variantes) {
  const { atributos } = variantes
  if (atributos.some((a) => !a.nombre.trim())) {
    return 'Ingresá el nombre de cada atributo, por ejemplo Talle'
  }
  const vacio = atributos.find((a) => !a.valores.length)
  if (vacio) return `Agregá al menos un valor en ${vacio.nombre.trim()}`
  if (hayRepetidos(atributos.map((a) => a.nombre.trim()))) {
    return 'Hay dos atributos con el mismo nombre'
  }
  const cuantas = cuantasCombinaciones(variantes)
  if (cuantas > MAX_VARIANTES) {
    return `Un producto puede tener hasta ${MAX_VARIANTES} variantes y esos valores arman ${cuantas}: quitá algunos`
  }
  if (!elegidasDe(variantes).length) return 'Elegí al menos una variante'
}

// null = está bien.
export function erroresDeFila({ precioVenta, codigosBarras }: FilaVariante) {
  const errores: ErroresVariantes['filas'][string] = {}
  if (precioVenta.trim() && leerImporte(precioVenta) === null) {
    errores.precioVenta = 'Ingresá un importe desde 0'
  }
  const errorCodigos = errorDeCodigos(codigosBarras)
  if (errorCodigos) errores.codigosBarras = errorCodigos
  return Object.keys(errores).length ? errores : null
}

// null = están bien. Que un SKU o un código esté en uso lo controla el backend.
export function erroresDe(variantes: Variantes): ErroresVariantes | null {
  const general = errorGeneral(variantes)
  if (general) return { ...SIN_ERRORES, general }
  const filas: ErroresVariantes['filas'] = {}
  for (const valores of elegidasDe(variantes)) {
    const errores = erroresDeFila(datosDe(variantes, valores))
    if (errores) filas[nombreVariante(valores)] = errores
  }
  return Object.keys(filas).length ? { filas } : null
}

export const aPedidoVariantes = (variantes: Variantes): NuevasVariantes => ({
  atributos: variantes.atributos.map((a) => a.nombre.trim()),
  combinaciones: elegidasDe(variantes).map((valores) => {
    const { precioVenta, sku, codigosBarras } = datosDe(variantes, valores)
    return {
      valores,
      precioVenta: leerImporte(precioVenta),
      sku,
      codigosBarras: listaDeCodigos(codigosBarras),
    }
  }),
})
