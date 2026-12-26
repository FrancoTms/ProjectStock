import { useSyncExternalStore } from 'react'

// En localStorage para que todas las pestañas compartan la sesión y el aviso.
const CLAVE = 'stockai.token'
const CLAVE_EXPIRADA = 'stockai.sesion-expirada'

export type Usuario = {
  id: string
  nombre: string
  email: string
  negocioId: string | null
  esCompartida: boolean
  // Tiene la contraseña que le dio el administrador: debe cambiarla (HU-01-13).
  passwordInicial: boolean
  // Sin verificar el correo no puede crear una empresa (HU-01-14).
  emailVerificado: boolean
  // Si StockAI la suspende, el personal no puede operar (HU-01-36).
  estadoEmpresa: 'ACTIVO' | 'SUSPENDIDO' | 'BAJA' | null
  // Último día para pedir que se revierta la baja, sin hora: "2027-01-31" (HU-01-33).
  bajaReversibleHasta: string | null
}

const oyentes = new Set<() => void>()

const avisar = () => oyentes.forEach((oyente) => oyente())

export const obtenerToken = () => localStorage.getItem(CLAVE)

export function guardarSesion(token: string) {
  localStorage.removeItem(CLAVE_EXPIRADA)
  localStorage.setItem(CLAVE, token)
  avisar()
}

export function borrarSesion({ porVencimiento = false } = {}) {
  if (porVencimiento) localStorage.setItem(CLAVE_EXPIRADA, '1')
  else localStorage.removeItem(CLAVE_EXPIRADA)
  localStorage.removeItem(CLAVE)
  avisar()
}

function suscribir(oyente: () => void) {
  oyentes.add(oyente)
  // `storage` avisa los cambios hechos en otras pestañas.
  window.addEventListener('storage', oyente)
  return () => {
    oyentes.delete(oyente)
    window.removeEventListener('storage', oyente)
  }
}

export const useToken = () => useSyncExternalStore(suscribir, obtenerToken)
export const useSesionExpirada = () =>
  useSyncExternalStore(suscribir, () => localStorage.getItem(CLAVE_EXPIRADA) !== null)
