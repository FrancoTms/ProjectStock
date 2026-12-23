import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'

export type Sucursal = {
  id: string
  nombre: string
  direccion: string | null
  telefono: string | null
  esPrincipal: boolean
  activa: boolean
  creadoEn: string
  // Usuarios activos asignados.
  usuarios: number
}

// maximo: sucursales activas que permite el plan; null = sin límite.
export type ListaSucursales = { sucursales: Sucursal[]; maximo: number | null; plan: string }

export const useSucursales = () =>
  useQuery({
    queryKey: ['sucursales'],
    queryFn: async () => (await api.get<ListaSucursales>('/sucursales')).data,
  })
