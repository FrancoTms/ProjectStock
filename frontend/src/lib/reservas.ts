import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { usePermisos } from '@/lib/permisos'
import { leerFiltrosComunes } from '@/lib/productos'
import type { AlertaDeStock, FiltrosCritico } from '@/lib/stock'
import { useSucursalActiva } from '@/lib/sucursales'

// Reserva de stock para un cliente (HU-02-42).

// Los mismos que el backend (reservas.dto.ts).
export const ESTADOS_RESERVA = {
  VIGENTE: 'Vigentes',
  VENCIDA: 'Vencidas',
  CANCELADA: 'Canceladas',
} as const

export type EstadoReserva = keyof typeof ESTADOS_RESERVA

// Los topes del backend.
export const LARGO_REFERENCIA = 120
export const DIAS_MAXIMO = 365

// "2027-01-31" más esos días.
export const sumarDias = (dia: string, dias: number) =>
  new Date(Date.parse(`${dia}T00:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10)

export type Reserva = {
  id: string
  cantidad: string
  // Para quién es.
  referencia: string
  // Hasta qué día vale: "2027-01-31".
  vencimiento: string
  // Los que faltan. 0 = vence hoy y todavía vale; negativo = ya venció.
  dias: number
  estado: EstadoReserva
  // false = se perdió mercadería y ya no hay para todo lo reservado.
  alcanza: boolean
  creadaPor: string
  creadoEn: string
  canceladaPor: string | null
  canceladaEn: string | null
  // El id es el que se abre: en una variante, el del producto que la agrupa.
  producto: AlertaDeStock['producto']
  sucursalId: string
  sucursal: string
}

type Reservas = {
  reservas: Reserva[]
  total: number
  // false = nunca se reservó nada en esas sucursales.
  hayReservas: boolean
  pagina: number
  paginas: number
}

export type FiltrosReservas = FiltrosCritico & { estado: EstadoReserva }

const CODIGOS = Object.keys(ESTADOS_RESERVA) as EstadoReserva[]

export const leerFiltrosReservas = (params: URLSearchParams): FiltrosReservas => ({
  ...leerFiltrosComunes(params),
  estado: CODIGOS.find((estado) => estado === params.get('estado')) ?? 'VIGENTE',
})

export function aDireccionReservas({ buscar, categoria, estado, pagina }: FiltrosReservas) {
  const params = new URLSearchParams()
  if (buscar) params.set('buscar', buscar)
  if (categoria) params.set('categoria', categoria)
  if (estado !== 'VIGENTE') params.set('estado', estado)
  if (pagina > 1) params.set('pagina', String(pagina))
  return params
}

// Las de la sucursal elegida en la barra superior o de todas. Con 'stock' se actualiza
// solo después de mover algo.
export const useReservas = (filtros: FiltrosReservas) =>
  useQuery({
    queryKey: ['stock', 'reservas', filtros],
    queryFn: async () => (await api.get<Reservas>('/stock/reservas', { params: filtros })).data,
    placeholderData: keepPreviousData,
  })

// En qué sucursales puede reservar. Vacío = en ninguna, o el plan no lo incluye.
export function useDondeReservar() {
  const { data: activa } = useSucursalActiva()
  const { puede, data: mios } = usePermisos()
  if (!puede('stock.reservar') || !mios?.plan?.funciones.includes('REPOSICION')) return []
  return activa?.disponibles.filter((s) => !s.soloConsulta) ?? []
}
