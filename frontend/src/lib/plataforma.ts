import { useQuery } from '@tanstack/react-query'
import axios, { isAxiosError } from 'axios'
import { useSyncExternalStore } from 'react'
import type { Vencimiento } from '@/lib/empresa'

// Sesión del panel interno de StockAI (HU-01-35). Va aparte de la sesión de
// las empresas: se puede tener abierta una de cada una.
const CLAVE = 'stockai.plataforma.token'

export type AdminPlataforma = { id: string; nombre: string; email: string }

const oyentes = new Set<() => void>()
const avisar = () => oyentes.forEach((oyente) => oyente())

export const obtenerTokenPlataforma = () => localStorage.getItem(CLAVE)

export function guardarSesionPlataforma(token: string) {
  localStorage.setItem(CLAVE, token)
  avisar()
}

export function borrarSesionPlataforma() {
  localStorage.removeItem(CLAVE)
  avisar()
}

function suscribir(oyente: () => void) {
  oyentes.add(oyente)
  window.addEventListener('storage', oyente)
  return () => {
    oyentes.delete(oyente)
    window.removeEventListener('storage', oyente)
  }
}

export const useTokenPlataforma = () => useSyncExternalStore(suscribir, obtenerTokenPlataforma)

export const apiPlataforma = axios.create({ baseURL: '/api/plataforma' })

apiPlataforma.interceptors.request.use((config) => {
  const token = obtenerTokenPlataforma()
  if (token) config.headers.set('Authorization', `Bearer ${token}`)
  return config
})

apiPlataforma.interceptors.response.use(undefined, (error) => {
  const token = obtenerTokenPlataforma()
  if (
    token &&
    isAxiosError(error) &&
    error.response?.status === 401 &&
    error.config?.headers.get('Authorization') === `Bearer ${token}`
  ) {
    borrarSesionPlataforma()
  }
  return Promise.reject(error)
})

export const useAdminPlataforma = () =>
  useQuery({
    queryKey: ['plataforma', 'admin'],
    queryFn: async () => (await apiPlataforma.get<AdminPlataforma>('/auth/me')).data,
  })

// Gestión de empresas (HU-01-36).
// PENDIENTE: alta asistida que el Dueño todavía no aceptó (HU-01-37).
export type EstadoEmpresa = 'ACTIVO' | 'SUSPENDIDO' | 'BAJA' | 'PENDIENTE'

type ResumenPlan = { codigo: string; nombre: string }

export type EmpresaCliente = {
  id: string
  nombre: string
  razonSocial: string | null
  cuit: string | null
  estado: EstadoEmpresa
  creadoEn: string
  // El precio del plan es el que se ofrece hoy: rige al renovar (HU-01-45).
  plan: (ResumenPlan & { precioMensual: string | null }) | null
  // Lo que paga la empresa hasta entonces. null = a definir.
  precioMensual: string | null
  planSolicitado: ResumenPlan | null
  solicitadoEn: string | null
  // Los vencimientos se muestran con la fecha de la empresa.
  zonaHoraria: string
  vencimiento: Vencimiento
  usuarios: number
  ultimoAcceso: string | null
}

export type EventoEmpresa = {
  id: string
  tipo:
    | 'SUSPENSION'
    | 'REACTIVACION'
    | 'CAMBIO_PLAN'
    | 'PAGO'
    | 'ALTA'
    | 'INVITACION'
    | 'ACTIVACION'
    | 'BAJA'
    | 'BAJA_REVERTIDA'
  motivo: string | null
  creadoEn: string
  responsable: string
  planAnterior: ResumenPlan | null
  planNuevo: ResumenPlan | null
  // Hasta cuándo quedó pago el plan, en un PAGO.
  venceEn: string | null
}

export type DetalleEmpresa = EmpresaCliente & {
  email: string | null
  telefono: string | null
  // La dio de baja el Dueño (HU-01-33). reversibleHasta va sin hora: "2027-01-31".
  baja: { desde: string; reversibleHasta: string; sePuedeRevertir: boolean } | null
  dueno: { nombre: string; email: string } | null
  // A quién se invitó como Dueño, mientras no haya aceptado.
  invitacionDueno: { email: string; enviadaEn: string; expiraEn: string } | null
  sucursales: number
  // Sugerencia para el próximo pago, sin hora: "2027-01-31".
  proximoVencimiento: string
  historial: EventoEmpresa[]
}

// Al dar de alta una empresa o reenviar la invitación. Si el correo no salió, los
// cambios quedan guardados igual y se puede reenviar.
export type EmpresaInvitada = DetalleEmpresa & { correoEnviado: boolean }

export const CORREO_NO_ENVIADO =
  'No pudimos enviar el correo al dueño. Reenviá la invitación en unos minutos.'

export type FiltrosEmpresas = { buscar: string; estado: string; plan: string }

export const ESTADOS: Record<EstadoEmpresa, string> = {
  ACTIVO: 'Activa',
  SUSPENDIDO: 'Suspendida',
  BAJA: 'De baja',
  PENDIENTE: 'Pendiente de activación',
}

export const SITUACIONES: Record<Vencimiento['situacion'], string> = {
  AL_DIA: 'Al día',
  POR_VENCER: 'Por vencer',
  EN_GRACIA: 'En gracia',
  VENCIDO: 'Modo consulta',
}

export const useEmpresasClientes = (filtros: FiltrosEmpresas) =>
  useQuery({
    queryKey: ['plataforma', 'empresas', filtros],
    queryFn: async () =>
      (await apiPlataforma.get<EmpresaCliente[]>('/empresas', { params: filtros })).data,
    placeholderData: (anterior) => anterior,
  })

export const useEmpresaCliente = (id: string) =>
  useQuery({
    queryKey: ['plataforma', 'empresa', id],
    queryFn: async () => (await apiPlataforma.get<DetalleEmpresa>(`/empresas/${id}`)).data,
  })
