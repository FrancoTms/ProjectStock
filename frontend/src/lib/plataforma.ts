import { useQuery } from '@tanstack/react-query'
import axios, { isAxiosError } from 'axios'
import { useSyncExternalStore } from 'react'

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
export type EstadoEmpresa = 'ACTIVO' | 'SUSPENDIDO' | 'BAJA'

type ResumenPlan = { codigo: string; nombre: string }

export type EmpresaCliente = {
  id: string
  nombre: string
  razonSocial: string | null
  cuit: string | null
  estado: EstadoEmpresa
  creadoEn: string
  plan: ResumenPlan | null
  planSolicitado: ResumenPlan | null
  solicitadoEn: string | null
  usuarios: number
  ultimoAcceso: string | null
}

export type EventoEmpresa = {
  id: string
  tipo: 'SUSPENSION' | 'REACTIVACION' | 'CAMBIO_PLAN'
  motivo: string | null
  creadoEn: string
  responsable: string
  planAnterior: ResumenPlan | null
  planNuevo: ResumenPlan | null
}

export type DetalleEmpresa = EmpresaCliente & {
  email: string | null
  telefono: string | null
  dueno: { nombre: string; email: string } | null
  sucursales: number
  historial: EventoEmpresa[]
}

export type FiltrosEmpresas = { buscar: string; estado: string; plan: string }

export const ESTADOS: Record<EstadoEmpresa, string> = {
  ACTIVO: 'Activa',
  SUSPENDIDO: 'Suspendida',
  BAJA: 'De baja',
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

const fechaHora = new Intl.DateTimeFormat('es-AR', { dateStyle: 'short', timeStyle: 'short' })
const fecha = new Intl.DateTimeFormat('es-AR', { dateStyle: 'short' })

export const formatearFecha = (valor: string | null, conHora = false) =>
  valor ? (conHora ? fechaHora : fecha).format(new Date(valor)) : '—'
