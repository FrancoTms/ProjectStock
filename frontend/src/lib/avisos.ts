import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'

export type Aviso = {
  id: string
  titulo: string
  mensaje: string
  // null = no es de una sucursal en particular.
  sucursal: string | null
  // Pantalla que abre.
  ruta: string
  creadoEn: string
  leido: boolean
}

type PaginaAvisos = { avisos: Aviso[]; hayMas: boolean }

// Cada cuánto se busca si hay avisos nuevos. Con la pestaña oculta no se consulta.
const INTERVALO = 60_000

// La cantidad que muestra la campana (HU-01-29).
export const useAvisosSinLeer = (habilitado = true) =>
  useQuery({
    queryKey: ['avisos', 'sin-leer'],
    queryFn: async () => (await api.get<{ cantidad: number }>('/avisos/sin-leer')).data.cantidad,
    enabled: habilitado,
    refetchInterval: INTERVALO,
  })

export const useAvisos = () =>
  useInfiniteQuery({
    queryKey: ['avisos', 'lista'],
    queryFn: async ({ pageParam }) =>
      (await api.get<PaginaAvisos>('/avisos', { params: { antesDe: pageParam } })).data,
    initialPageParam: undefined as string | undefined,
    getNextPageParam: ({ avisos, hayMas }) => (hayMas ? avisos.at(-1)?.id : undefined),
  })

export type PreferenciaAviso = {
  tipo: string
  nombre: string
  descripcion: string
  // Los de seguridad de la cuenta: llegan siempre.
  obligatorio: boolean
  sistema: boolean
  correo: boolean
}

const CLAVE_PREFERENCIAS = ['preferencias-avisos']

// Qué avisos recibe el usuario y por qué canal (HU-01-30).
export const usePreferenciasAvisos = () =>
  useQuery({
    queryKey: CLAVE_PREFERENCIAS,
    queryFn: async () => (await api.get<PreferenciaAviso[]>('/avisos/preferencias')).data,
  })

export function useGuardarPreferenciaAviso() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ tipo, sistema, correo }: PreferenciaAviso) =>
      api.put(`/avisos/preferencias/${tipo}`, { sistema, correo }),
    // Se espera a la lista nueva: hasta entonces la casilla muestra lo elegido.
    onSettled: () => queryClient.invalidateQueries({ queryKey: CLAVE_PREFERENCIAS }),
  })
}

// Sin id, los marca todos.
export function useMarcarLeido() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id?: string) => api.put(id ? `/avisos/${id}/leido` : '/avisos/leidos'),
    // También si falla: pudo cambiar desde otro dispositivo.
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['avisos'] }),
  })
}
