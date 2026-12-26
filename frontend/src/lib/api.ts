import axios, { isAxiosError } from 'axios'
import { queryClient } from '@/lib/queryClient'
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
  // StockAI suspendió la empresa mientras se usaba, o el Dueño la dio de baja: se
  // vuelve a pedir el usuario y la app muestra el aviso (HU-01-36, HU-01-33).
  if (
    isAxiosError<{ codigo?: string }>(error) &&
    ['EMPRESA_SUSPENDIDA', 'EMPRESA_DE_BAJA'].includes(error.response?.data?.codigo ?? '')
  ) {
    void queryClient.invalidateQueries({ queryKey: ['usuario'] })
  }
  // Terminó la gracia mientras se usaba: aparece el aviso (HU-01-43).
  if (
    isAxiosError<{ codigo?: string }>(error) &&
    error.response?.data?.codigo === 'PLAN_VENCIDO'
  ) {
    void queryClient.invalidateQueries({ queryKey: ['empresa'], exact: true })
  }
  return Promise.reject(error)
})
