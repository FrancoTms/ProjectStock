import { isAxiosError } from 'axios'

export type Invitacion = {
  id: string
  email: string
  estado: 'PENDIENTE' | 'ACEPTADA' | 'EXPIRADA' | 'REVOCADA'
  expiraEn: string
  rol: { id: string; nombre: string; esAdministrador: boolean }
  sucursales: { id: string; nombre: string }[]
}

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
