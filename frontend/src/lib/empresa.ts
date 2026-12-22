import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'

type ResumenPlan = { codigo: string; nombre: string }

export type Empresa = {
  id: string
  nombre: string
  suscripcion: {
    estado: 'ACTIVA' | 'SUSPENDIDA' | 'VENCIDA'
    plan: ResumenPlan
    planSolicitado: ResumenPlan | null
  } | null
}

export const useEmpresaActual = (habilitado = true) =>
  useQuery({
    queryKey: ['empresa'],
    queryFn: async () => (await api.get<{ empresa: Empresa | null }>('/empresas/actual')).data.empresa,
    enabled: habilitado,
  })
