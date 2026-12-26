import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import type { Lote } from '@/lib/lotes'
import { leerFiltrosComunes } from '@/lib/productos'
import type { AlertaDeStock, FiltrosCritico } from '@/lib/stock'

// Lotes vencidos y por vencer (HU-02-40).

// Los mismos que el backend (vencimientos.dto.ts).
export const ESTADOS_VENCIMIENTO = {
  VENCIDO: { nombre: 'Vencido', estilo: 'bg-red-50 text-red-800' },
  POR_VENCER: { nombre: 'Por vencer', estilo: 'bg-amber-50 text-amber-900' },
} as const

export type EstadoVencimiento = keyof typeof ESTADOS_VENCIMIENTO

export type LotePorVencer = Pick<Lote, 'id' | 'codigo' | 'vencimiento' | 'cantidad'> & {
  // Los que faltan; negativo = ya venció. 0 = vence hoy y todavía sirve.
  dias: number
  // A costo; null = el producto no tiene costo. No viene si no tiene permiso para verlo.
  valor?: string | null
  // El que se mueve. En una variante, distinto del que se abre.
  productoId: string
  producto: AlertaDeStock['producto']
  sucursalId: string
  sucursal: string
}

export type TotalVencimientos = {
  lotes: number
  // Solo con permiso para ver los costos.
  valor?: string
  // Cuántos no suman porque el producto no tiene costo.
  sinCosto?: number
}

type Vencimientos = {
  // Primero lo que vence antes.
  lotes: LotePorVencer[]
  // Los dos, aunque se filtre por uno.
  vencidos: TotalVencimientos
  porVencer: TotalVencimientos
  // Con cuánta anticipación se muestran y se avisan.
  diasDeAviso: number
  total: number
  pagina: number
  paginas: number
}

// "" = los dos.
export type FiltrosVencimientos = FiltrosCritico & { estado: EstadoVencimiento | '' }

const CODIGOS = Object.keys(ESTADOS_VENCIMIENTO) as EstadoVencimiento[]

export const leerFiltrosVencimientos = (params: URLSearchParams): FiltrosVencimientos => ({
  ...leerFiltrosComunes(params),
  estado: CODIGOS.find((estado) => estado === params.get('estado')) ?? '',
})

export function aDireccionVencimientos({ pagina, ...filtros }: FiltrosVencimientos) {
  const params = new URLSearchParams(Object.entries(filtros).filter(([, valor]) => valor))
  if (pagina > 1) params.set('pagina', String(pagina))
  return params
}

// Los de la sucursal elegida en la barra superior o de todas. Con 'stock' se actualiza solo
// después de mover algo.
export const useVencimientos = (filtros: FiltrosVencimientos) =>
  useQuery({
    queryKey: ['stock', 'vencimientos', filtros],
    queryFn: async () =>
      (await api.get<Vencimientos>('/stock/vencimientos', { params: filtros })).data,
    placeholderData: keepPreviousData,
  })
