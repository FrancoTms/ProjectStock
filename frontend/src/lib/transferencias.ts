import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import type { ProductoEscaneado } from '@/lib/escaneo'
import { leerFiltrosComunes, type UnidadMedida } from '@/lib/productos'

// Los mismos que el backend (EstadoTransferencia).
export const ESTADOS_TRANSFERENCIA = {
  EN_TRANSITO: { nombre: 'En tránsito', estilo: 'bg-amber-50 text-amber-900' },
  RECIBIDA: { nombre: 'Recibida', estilo: 'bg-green-50 text-green-800' },
  CANCELADA: { nombre: 'Cancelada', estilo: 'bg-muted text-muted-foreground' },
} as const

export type EstadoTransferencia = keyof typeof ESTADOS_TRANSFERENCIA

export const CODIGOS_ESTADO = Object.keys(ESTADOS_TRANSFERENCIA) as EstadoTransferencia[]

type Lugar = { id: string; nombre: string }

type Transferencia = {
  id: string
  estado: EstadoTransferencia
  origen: Lugar
  destino: Lugar
  enviadaPor: string
  creadoEn: string
  // Quién la recibió o la canceló. null = sigue en tránsito.
  cerradaPor: string | null
  cerradaEn: string | null
}

export type TransferenciaListada = Transferencia & { productos: number }

export type TransferenciaDetallada = Transferencia & {
  observacion: string | null
  productos: {
    // El que se abre: en una variante, el que la agrupa.
    id: string
    sku: string
    nombre: string
    variante: string | null
    unidadMedida: UnidadMedida
    cantidad: string
  }[]
  // Según dónde trabaja quien la mira y sus permisos.
  puedeRecibir: boolean
  puedeCancelar: boolean
}

type ListaTransferencias = {
  transferencias: TransferenciaListada[]
  total: number
  pagina: number
  paginas: number
}

export type FiltrosTransferencias = { estado: EstadoTransferencia | ''; pagina: number }

// Los filtros van en la dirección. Lo que no es válido se ignora.
export const leerFiltrosTransferencias = (params: URLSearchParams): FiltrosTransferencias => ({
  estado: CODIGOS_ESTADO.find((estado) => estado === params.get('estado')) ?? '',
  pagina: leerFiltrosComunes(params).pagina,
})

export function aDireccionTransferencias({ estado, pagina }: FiltrosTransferencias) {
  const params = new URLSearchParams()
  if (estado) params.set('estado', estado)
  if (pagina > 1) params.set('pagina', String(pagina))
  return params
}

// Las que salen de la sucursal elegida en la barra superior o van hacia ella, o las de
// todas (HU-02-31).
export const useTransferencias = (filtros: FiltrosTransferencias) =>
  useQuery({
    queryKey: ['stock', 'transferencias', filtros],
    queryFn: async () =>
      (await api.get<ListaTransferencias>('/stock/transferencias', { params: filtros })).data,
    // Mientras llega lo nuevo queda lo anterior, sin parpadeos.
    placeholderData: keepPreviousData,
  })

export const useTransferencia = (id: string) =>
  useQuery({
    queryKey: ['stock', 'transferencia', id],
    queryFn: async () =>
      (await api.get<TransferenciaDetallada>(`/stock/transferencias/${id}`)).data,
  })

// Todas las que operan, también las que el usuario no tiene asignadas.
export const useDestinos = () =>
  useQuery({
    queryKey: ['sucursales', 'destinos'],
    queryFn: async () => (await api.get<Lugar[]>('/stock/transferencias/destinos')).data,
  })

// Los primeros que coinciden, con lo que hay en el origen.
export const useProductosParaTransferir = (sucursalId: string, buscar: string) =>
  useQuery({
    queryKey: ['stock', 'para-transferir', sucursalId, buscar],
    queryFn: async () =>
      (
        await api.get<ProductoEscaneado[]>('/stock/transferencias/productos', {
          params: { sucursalId, buscar },
        })
      ).data,
    enabled: !!buscar,
    placeholderData: (anterior) => (buscar ? anterior : undefined),
  })
