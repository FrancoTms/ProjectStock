import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'

export type Plan = {
  codigo: string
  nombre: string
  descripcion: string | null
  // Decimal como texto; null = a definir.
  precioMensual: string | null
  usuariosDescripcion: string
  caracteristicas: { titulo: string; valor: string }[]
}

export type PlanElegido = { plan: { codigo: string; nombre: string } | null }

const pesos = new Intl.NumberFormat('es-AR', {
  style: 'currency',
  currency: 'ARS',
  maximumFractionDigits: 0,
})

export const formatearPrecio = (precio: string | null) =>
  precio === null ? 'A definir' : `${pesos.format(Number(precio))} por mes`

export const usePlanes = () =>
  useQuery({
    queryKey: ['planes'],
    queryFn: async () => (await api.get<Plan[]>('/planes')).data,
  })

export const usePlanElegido = (habilitado = true) =>
  useQuery({
    queryKey: ['plan-elegido'],
    queryFn: async () => (await api.get<PlanElegido>('/planes/elegido')).data,
    enabled: habilitado,
  })
