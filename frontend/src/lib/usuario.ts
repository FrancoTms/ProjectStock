import { useMutation, useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { borrarSesion, type Usuario } from '@/lib/sesion'

// El usuario de la sesión actual.
export const useUsuarioActual = () =>
  useQuery({
    queryKey: ['usuario'],
    queryFn: async () => (await api.get<Usuario>('/auth/me')).data,
  })

export const useCerrarSesion = () =>
  useMutation({
    mutationFn: () => api.post('/auth/logout'),
    // Aunque falle la conexión, en este navegador la sesión se cierra igual.
    onSettled: () => borrarSesion(),
  })
