import { useQuery } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { api } from '@/lib/api'

export type Invitacion = {
  id: string
  email: string
  estado: 'PENDIENTE' | 'ACEPTADA' | 'EXPIRADA' | 'REVOCADA'
  // Último envío: cambia al reenviarla.
  enviadaEn: string
  expiraEn: string
  // null = la hizo StockAI.
  invitadoPor: { nombre: string; apellido: string | null } | null
  // id null = el rol se eliminó después.
  rol: { id: string | null; nombre: string; esAdministrador: boolean }
  sucursales: { id: string; nombre: string }[]
}

// Lo que ve la persona invitada antes de aceptar (HU-01-11).
export type InvitacionRecibida = {
  email: string
  expiraEn: string
  empresa: string
  rol: { nombre: string; esAdministrador: boolean }
  sucursales: { id: string; nombre: string }[]
  // Ya se registró con ese correo: acepta con esa cuenta.
  tieneCuenta: boolean
}

export const useInvitaciones = () =>
  useQuery({
    queryKey: ['invitaciones'],
    queryFn: async () => (await api.get<Invitacion[]>('/invitaciones')).data,
  })

type Rechazo = { codigo?: string; invitacion?: Invitacion }

const rechazo = (error: unknown) =>
  isAxiosError<Rechazo>(error) ? error.response?.data : undefined

// Si ya había una para ese correo, la que está pendiente: se ofrece reenviarla.
export const invitacionPendiente = (error: unknown) =>
  rechazo(error)?.codigo === 'INVITACION_PENDIENTE' ? rechazo(error)?.invitacion : undefined

export const correoNoDisponible = (error: unknown) =>
  rechazo(error)?.codigo === 'CORREO_NO_DISPONIBLE'

// El correo no salió: el backend manda un 503 con el motivo.
export const correoNoEnviado = (error: unknown) => rechazo(error)?.codigo === 'CORREO_NO_ENVIADO'

export const errorDeEnvio = (error: unknown) =>
  correoNoEnviado(error)
    ? 'No pudimos enviar el correo de invitación. Probá de nuevo en unos minutos.'
    : 'No pudimos enviar la invitación.'

// La persona se registró con ese correo después de abrir el enlace.
export const cuentaExistente = (error: unknown) => rechazo(error)?.codigo === 'CUENTA_EXISTENTE'
