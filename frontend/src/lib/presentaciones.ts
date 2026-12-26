import { useQuery } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { api } from '@/lib/api'
import { formatearCantidad, leerCantidad, type UnidadMedida } from '@/lib/productos'

// Los bultos en los que viene un producto (HU-02-09). El stock se lleva siempre en su
// unidad de medida: el bulto sirve para escribir la cantidad.
export type Presentacion = {
  id: string
  nombre: string
  // Cuánto trae, en la unidad de medida del producto.
  unidades: string
  // null = no tiene uno propio.
  codigoBarras: string | null
}

// "Caja x 12", "Bolsa x 25 kg". Como en el backend (src/productos/presentaciones.ts).
export const nombrePresentacion = (
  { nombre, unidades }: { nombre: string; unidades: string | number },
  unidad: UnidadMedida,
) => `${nombre} x ${formatearCantidad(unidades, unidad).replace(/ unidad(es)?$/, '')}`

// Lo que son esos bultos en la unidad del producto. null = no es una cantidad entera.
export function enUnidades(texto: string, { unidades }: Presentacion) {
  const bultos = leerCantidad(texto)
  if (bultos === null || !Number.isInteger(bultos)) return null
  // Sin los errores de redondeo de 0,1 × 3.
  return Number((bultos * Number(unidades)).toFixed(3))
}

// Lo que va en el pedido. unidades: si ya no trae eso, el backend lo rechaza.
export const aBulto = (presentacion: Presentacion | null) =>
  presentacion && {
    presentacionId: presentacion.id,
    unidades: Number(presentacion.unidades),
  }

// La cambiaron o la quitaron mientras se cargaba la cantidad: en qué producto.
export function presentacionCambiada(error: unknown) {
  if (!isAxiosError<{ codigo?: string; productoId?: string }>(error)) return undefined
  const { codigo, productoId } = error.response?.data ?? {}
  return codigo === 'PRESENTACION_CAMBIO' ? productoId : undefined
}

// Las de un producto que se está ajustando. Con 'stock' se actualizan al cambiarlas.
export const usePresentaciones = (productoId: string) =>
  useQuery({
    queryKey: ['stock', 'presentaciones', productoId],
    queryFn: async () =>
      (await api.get<Presentacion[]>(`/stock/presentaciones/${productoId}`)).data,
  })
