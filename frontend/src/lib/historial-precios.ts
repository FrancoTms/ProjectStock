import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { leerDia } from '@/lib/movimientos'
import { leerFiltrosComunes } from '@/lib/productos'

// Los mismos que el backend (OrigenPrecio).
export const ORIGENES_PRECIO = {
  MANUAL: 'Edición',
  MASIVO: 'Actualización masiva',
  COMPRA: 'Compra',
  IMPORTACION: 'Importación',
} as const

// Un cambio de costo o de precio, siempre con los dos importes.
export type CambioDePrecio = {
  id: string
  origen: keyof typeof ORIGENES_PRECIO
  autor: string
  creadoEn: string
  // null = el del producto.
  variante: string | null
  // null = sin cargar.
  costoAnterior: string | null
  costoNuevo: string | null
  precioAnterior: string
  precioNuevo: string
  // null = sin costo cargado, o en 0.
  margenAnterior: string | null
  margenNuevo: string | null
}

export type HistorialPrecios = {
  producto: { id: string; nombre: string; conVariantes: boolean }
  cambios: CambioDePrecio[]
  total: number
  pagina: number
  paginas: number
}

// Vacío = sin límite. Las fechas van sin hora: "2027-01-31".
export type FiltrosPrecios = { desde: string; hasta: string; pagina: number }

// Van en la dirección, como en los movimientos. Lo que no es válido se ignora.
export const leerFiltrosPrecios = (params: URLSearchParams): FiltrosPrecios => ({
  desde: leerDia(params, 'desde'),
  hasta: leerDia(params, 'hasta'),
  pagina: leerFiltrosComunes(params).pagina,
})

export function aDireccionPrecios({ desde, hasta, pagina }: FiltrosPrecios) {
  const params = new URLSearchParams()
  if (desde) params.set('desde', desde)
  if (hasta) params.set('hasta', hasta)
  if (pagina > 1) params.set('pagina', String(pagina))
  return params
}

// Cómo cambiaron el costo y el precio de un producto (HU-02-13). Con 'stock' se actualiza
// solo después de una edición o una importación.
export const useHistorialPrecios = (id: string, filtros: FiltrosPrecios) =>
  useQuery({
    queryKey: ['stock', 'precios', id, filtros],
    queryFn: async () =>
      (await api.get<HistorialPrecios>(`/productos/${id}/precios`, { params: filtros })).data,
    // De otro producto no.
    placeholderData: (anterior, consulta) =>
      consulta?.queryKey[2] === id ? keepPreviousData(anterior) : undefined,
  })
