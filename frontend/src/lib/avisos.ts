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

// Sin id, los marca todos.
export function useMarcarLeido() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id?: string) => api.put(id ? `/avisos/${id}/leido` : '/avisos/leidos'),
    // También si falla: pudo cambiar desde otro dispositivo.
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['avisos'] }),
  })
}
