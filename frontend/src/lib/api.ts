import axios, { isAxiosError } from 'axios'
import { borrarSesion, obtenerToken } from '@/lib/sesion'

export const api = axios.create({
  baseURL: '/api',
})

api.interceptors.request.use((config) => {
  const token = obtenerToken()
  if (token) config.headers.set('Authorization', `Bearer ${token}`)
  return config
})

api.interceptors.response.use(undefined, (error) => {
  // Solo si el token rechazado sigue siendo el actual: una respuesta vieja no
  // tiene que cerrar una sesión nueva.
  const token = obtenerToken()
  if (
    token &&
    isAxiosError(error) &&
    error.response?.status === 401 &&
    error.config?.headers.get('Authorization') === `Bearer ${token}`
  ) {
    borrarSesion({ porVencimiento: true })
  }
  return Promise.reject(error)
})
