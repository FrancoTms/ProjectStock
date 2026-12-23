import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import type { Usuario } from '@/lib/sesion'

// El usuario de la sesión actual.
export const useUsuarioActual = () =>
  useQuery({
    queryKey: ['usuario'],
    queryFn: async () => (await api.get<Usuario>('/auth/me')).data,
  })
