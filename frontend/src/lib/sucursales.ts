import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { z } from 'zod'
import { api } from '@/lib/api'

// Lo que se carga de una sucursal. Dirección y teléfono son opcionales.
export const sucursalSchema = z.object({
  nombre: z
    .string()
    .trim()
    .min(1, 'Ingresá el nombre de la sucursal')
    .max(100, 'El nombre no puede superar los 100 caracteres'),
  direccion: z.string().trim().max(200, 'La dirección no puede superar los 200 caracteres'),
  telefono: z
    .string()
    .trim()
    .refine(
      (telefono) => !telefono || /^\+?[\d\s()-]{6,30}$/.test(telefono),
      'El teléfono solo puede tener números, espacios, +, - y paréntesis',
    ),
})

export type SucursalForm = z.infer<typeof sucursalSchema>

export type Sucursal = {
  id: string
  nombre: string
  direccion: string | null
  telefono: string | null
  esPrincipal: boolean
  activa: boolean
  // Quedó fuera del plan tras una baja: se consulta pero no se opera (HU-01-42).
  soloConsulta: boolean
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

// Al desactivarla: cuántos trabajaban solo ahí y quedan sin ninguna (HU-01-21).
export type SucursalConEstado = Sucursal & { usuariosSinSucursal: number }

export type SucursalPropia = {
  id: string
  nombre: string
  esPrincipal: boolean
  soloConsulta?: boolean
}

// Donde trabaja el usuario de la sesión: el Dueño y los administradores, en todas
// las activas; los demás, en las asignadas (HU-01-22).
export const useMisSucursales = (habilitado = true) =>
  useQuery({
    queryKey: ['sucursales', 'mias'],
    queryFn: async () => (await api.get<SucursalPropia[]>('/sucursales/mias')).data,
    enabled: habilitado,
  })

// sucursal null = todas (solo Dueño y administradores con más de una).
export type SucursalActiva = {
  sucursal: SucursalPropia | null
  disponibles: SucursalPropia[]
  puedeVerTodas: boolean
}

// La sucursal elegida en la barra superior (HU-01-23). Las pantallas que
// muestran datos por sucursal la leen del backend, que la guarda por usuario.
export const useSucursalActiva = (habilitado = true) =>
  useQuery({
    queryKey: ['sucursales', 'activa'],
    queryFn: async () => (await api.get<SucursalActiva>('/sucursales/activa')).data,
    enabled: habilitado,
  })

// En qué sucursal se opera: la de la barra superior, la única que hay o, si se ven
// todas, la que se elija en la pantalla con <ElegirSucursal>.
export function useSucursalParaOperar() {
  const activa = useSucursalActiva()
  const [elegida, setElegida] = useState('')
  const operables = activa.data?.disponibles.filter((s) => !s.soloConsulta) ?? []
  const id = activa.data?.sucursal?.id ?? elegida
  return {
    activa,
    operables,
    elegida,
    onElegir: setElegida,
    sucursal:
      operables.length === 1 && !activa.data?.sucursal
        ? operables[0]
        : operables.find((s) => s.id === id),
    variasSucursales: (activa.data?.disponibles.length ?? 0) > 1,
  }
}
