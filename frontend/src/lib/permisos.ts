import { useQuery } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { api } from '@/lib/api'

export type ClaveRol = 'DUENO' | 'ADMINISTRADOR' | 'ENCARGADO' | 'EMPLEADO'

export type MisPermisos = {
  rol: { id: string; nombre: string; clave: ClaveRol | null; esAdministrador: boolean } | null
  permisos: string[]
  // Plan vigente de la empresa con sus funciones, para el candado del menú.
  plan: { codigo: string; nombre: string; funciones: string[] } | null
}

export type Permiso = {
  codigo: string
  modulo: string
  descripcion: string
  // Los que hacen falta para que sirva, incluidos los que piden esos.
  requiere?: string[]
}

export type Rol = {
  id: string
  clave: ClaveRol | null
  nombre: string
  descripcion: string | null
  esSistema: boolean
  esAdministrador: boolean
  permisos: string[]
  usuarios: number
  // Si el plan deja asignarlo.
  disponible: boolean
}

export type UsuarioDeEmpresa = {
  id: string
  nombre: string
  apellido: string | null
  email: string
  activo: boolean
  esCompartida: boolean
  ultimoAcceso: string | null
  rol: { id: string; clave: ClaveRol | null; nombre: string } | null
  // Asignadas. El Dueño y los administradores trabajan en todas igual.
  sucursales: { id: string; nombre: string }[]
}

// Se vuelven a pedir al volver a la pestaña: un cambio de rol se ve sin
// cerrar sesión. Igual el backend controla cada pedido.
export const usePermisos = () => {
  const consulta = useQuery({
    queryKey: ['permisos', 'mios'],
    queryFn: async () => (await api.get<MisPermisos>('/permisos/mios')).data,
  })
  const permisos = consulta.data?.permisos ?? []
  return {
    ...consulta,
    puede: (...requeridos: string[]) => requeridos.every((p) => permisos.includes(p)),
  }
}

export const useCatalogoPermisos = () =>
  useQuery({
    queryKey: ['permisos', 'catalogo'],
    queryFn: async () => (await api.get<Permiso[]>('/permisos')).data,
    staleTime: Infinity,
  })

export const useRoles = (habilitado = true) =>
  useQuery({
    queryKey: ['roles'],
    queryFn: async () => (await api.get<Rol[]>('/roles')).data,
    enabled: habilitado,
  })

export const useUsuarios = (habilitado = true) =>
  useQuery({
    queryKey: ['usuarios'],
    queryFn: async () => (await api.get<UsuarioDeEmpresa[]>('/usuarios')).data,
    enabled: habilitado,
  })

// Para no ofrecer lo que el backend rechaza: nadie asigna ni gestiona un rol con
// más permisos que el propio.
export const noSuperaA =
  (propios: string[]) =>
  (rol: Rol): boolean =>
    rol.permisos.every((permiso) => propios.includes(permiso))

// El backend rechaza un permiso sin los que necesita (HU-02-46): se suman solos.
export const conRequeridos = (catalogo: Permiso[], elegidos: string[]) => [
  ...new Set([
    ...elegidos,
    ...catalogo.flatMap((p) => (elegidos.includes(p.codigo) ? (p.requiere ?? []) : [])),
  ]),
]

// Al quitar uno se van también los que lo necesitan.
export const sinDependientes = (catalogo: Permiso[], elegidos: string[], quitado: string) =>
  elegidos.filter(
    (codigo) => !catalogo.find((p) => p.codigo === codigo)?.requiere?.includes(quitado),
  )

export const nombreDeRolRepetido = (error: unknown) =>
  isAxiosError<{ codigo?: string }>(error) && error.response?.data?.codigo === 'NOMBRE_REPETIDO'

// Rechazos del plan: la pantalla ofrece mejorarlo.
export const esRechazoDelPlan = (error: unknown) =>
  isAxiosError<{ codigo?: string }>(error) &&
  ['LIMITE_ALCANZADO', 'FUNCION_NO_INCLUIDA'].includes(error.response?.data?.codigo ?? '')

// El mensaje del backend (acceso denegado, plan, cupo) o uno genérico.
export const mensajeDeError = (error: unknown, generico: string) => {
  if (isAxiosError<{ message?: unknown }>(error)) {
    const { message } = error.response?.data ?? {}
    // Sin respuesta (se cortó la conexión) va el genérico.
    if (error.response && error.response.status < 500) {
      if (typeof message === 'string') return message
      // Los errores de validación llegan como lista.
      if (Array.isArray(message) && typeof message[0] === 'string') return message[0]
    }
  }
  return generico
}
