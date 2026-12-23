import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'

type PlanResumen = {
  codigo: string
  nombre: string
  // Decimal como texto; null = a definir.
  precioMensual: string | null
  orden: number
}

type Uso = { usados: number; maximo: number | null }

// "Mi plan" de la empresa (HU-01-40). Solo lo ve quien puede gestionarlo.
export type MiPlan = {
  estado: 'ACTIVA' | 'SUSPENDIDA' | 'VENCIDA'
  iniciaEn: string
  venceEn: string | null
  plan: PlanResumen
  solicitud: { plan: PlanResumen; solicitadoEn: string } | null
  uso: Record<'usuarios' | 'administradores' | 'sucursales', Uso>
}

export const useMiPlan = () =>
  useQuery({
    queryKey: ['mi-plan'],
    queryFn: async () => (await api.get<MiPlan>('/plan')).data,
  })
