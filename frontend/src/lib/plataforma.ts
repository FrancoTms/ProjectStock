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
