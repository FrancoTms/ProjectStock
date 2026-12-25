import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import type { Vencimiento } from '@/lib/empresa'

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
  vencimiento: Vencimiento
  // Lo que paga hoy; el de plan.precioMensual le toca al renovar (HU-01-45).
  precioMensual: string | null
  plan: PlanResumen
  solicitud: { plan: PlanResumen; solicitadoEn: string } | null
  // Baja a un plan inferior pendiente (HU-01-42).
  baja: { plan: PlanResumen; aplicaEn: string; cuentasQueSeConservan: number } | null
  uso: Record<'usuarios' | 'administradores' | 'sucursales', Uso>
}

export const useMiPlan = () =>
  useQuery({
    queryKey: ['mi-plan'],
    queryFn: async () => (await api.get<MiPlan>('/plan')).data,
  })

// Lo que pasaría al bajar a ese plan, para mostrarlo antes de confirmar.
// lugar: cuántas se pueden conservar además de la del Dueño o la principal;
// null = sin límite.
export type VistaPreviaBaja = {
  plan: { codigo: string; nombre: string; precioMensual: string | null }
  // null = el período pagado ya terminó: se aplica al confirmar.
  aplicaEn: string | null
  funcionesQuePierde: string[]
  // 0 si el plan nuevo las sigue incluyendo.
  transferenciasEnTransito: number
  cuentaCompartida: boolean
  usuarios: {
    lista: {
      id: string
      nombre: string
      apellido: string | null
      email: string
      esCompartida: boolean
      rol: { nombre: string; esAdministrador: boolean } | null
    }[]
    lugar: number | null
    lugarAdministradores: number | null
  }
  sucursales: {
    principal: { id: string; nombre: string } | null
    otras: { id: string; nombre: string }[]
    lugar: number | null
  }
}

export const useVistaPreviaBaja = (plan: string | null) =>
  useQuery({
    queryKey: ['mi-plan', 'baja', plan],
    queryFn: async () => (await api.get<VistaPreviaBaja>('/plan/baja', { params: { plan } })).data,
    enabled: !!plan,
  })
