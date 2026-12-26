import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import type { ProductoEscaneado } from '@/lib/escaneo'
import type { LoteMovido } from '@/lib/lotes'
import { leerFiltrosComunes, type UnidadMedida } from '@/lib/productos'
import { MOTIVOS } from '@/lib/stock'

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
  // Qué día se espera que llegue (HU-02-41): "2027-01-31". null = sin indicar.
  fechaEstimada: string | null
  // Tendría que haber llegado antes de hoy y sigue en tránsito.
  atrasada: boolean
  // Quién la recibió o la canceló. null = sigue en tránsito.
  cerradaPor: string | null
  cerradaEn: string | null
}

export type TransferenciaListada = Transferencia & {
  productos: number
  // De alguno llegó menos (HU-02-32).
  conDiferencias: boolean
}

// Por qué llegó menos (HU-02-32). Los mismos que el backend (transferencias.dto.ts).
export const MOTIVOS_DIFERENCIA = {
  FALTANTE: MOTIVOS.FALTANTE,
  ROTURA: MOTIVOS.ROTURA,
  VENCIDO: MOTIVOS.VENCIDO,
  ROBO: MOTIVOS.ROBO,
} as const

export type MotivoDiferencia = keyof typeof MOTIVOS_DIFERENCIA

// Qué se hace con lo que no llegó: se da por perdido o vuelve al stock del origen.
export type DestinoDiferencia = 'MERMA' | 'ORIGEN'

export type ProductoTransferido = {
  // El que se abre: en una variante, el que la agrupa.
  id: string
  // El que se envió: en una variante, ella.
  productoId: string
  sku: string
  nombre: string
  variante: string | null
  unidadMedida: UnidadMedida
  cantidad: string
  // De qué lotes salió (HU-02-39). Vacío = no lleva control de vencimiento.
  lotes: LoteMovido[]
  // null = no se recibió.
  recibida: string | null
  // Solo si llegó menos.
  motivoDiferencia: MotivoDiferencia | null
  destinoDiferencia: DestinoDiferencia | null
}

// Lo que falta de uno, sin los errores de redondeo de 0,3 - 0,1.
export const loQueFalta = (enviada: string | number, recibida: string | number) =>
  Number((Number(enviada) - Number(recibida)).toFixed(3))

export type TransferenciaDetallada = Transferencia & {
  observacion: string | null
  // La que se dejó al recibirla con diferencias.
  observacionRecepcion: string | null
  productos: ProductoTransferido[]
  // Según dónde trabaja quien la mira y sus permisos.
  puedeRecibir: boolean
  // Si lo que no llegó puede volver al origen.
  puedeVolver: boolean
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
