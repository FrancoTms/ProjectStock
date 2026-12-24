import { useQuery } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { api } from '@/lib/api'

type ResumenPlan = { codigo: string; nombre: string }

// Vencimiento de la suscripción (HU-01-43). EN_GRACIA: venció, pero sigue con el
// servicio completo. VENCIDO: modo consulta, no se registran operaciones.
export type Vencimiento = {
  situacion: 'AL_DIA' | 'POR_VENCER' | 'EN_GRACIA' | 'VENCIDO'
  // null = sin vencimiento.
  venceEn: string | null
  graciaHasta: string | null
  // Días que faltan; negativo = ya venció.
  dias: number | null
}

export type Empresa = {
  id: string
  nombre: string
  // Preferencias (HU-01-19). Para mostrar fechas e importes, usá useFormato().
  moneda: string
  zonaHoraria: string
  stockNegativo: 'NO_PERMITIR' | 'PERMITIR_CON_AVISO'
  suscripcion: {
    plan: ResumenPlan
    planSolicitado: ResumenPlan | null
    vencimiento: Vencimiento
  } | null
}

export const useEmpresaActual = (habilitado = true) =>
  useQuery({
    queryKey: ['empresa'],
    queryFn: async () => (await api.get<{ empresa: Empresa | null }>('/empresas/actual')).data.empresa,
    enabled: habilitado,
  })

export const CONDICIONES_IVA = {
  RESPONSABLE_INSCRIPTO: 'Responsable inscripto',
  MONOTRIBUTO: 'Monotributista',
  EXENTO: 'Exento',
} as const

export type CondicionIva = keyof typeof CONDICIONES_IVA

// Lo que se ve y edita en Ajustes (HU-01-18).
export type DatosEmpresa = {
  nombre: string
  razonSocial: string | null
  cuit: string | null
  condicionIva: CondicionIva | null
  email: string | null
  telefono: string | null
  tieneLogo: boolean
  actualizadoEn: string
}

export const useDatosEmpresa = () =>
  useQuery({
    queryKey: ['empresa', 'datos'],
    queryFn: async () => (await api.get<DatosEmpresa>('/empresas/actual/datos')).data,
  })

const comoDataUrl = (imagen: Blob) =>
  new Promise<string>((resolver, rechazar) => {
    const lector = new FileReader()
    lector.onload = () => resolver(lector.result as string)
    lector.onerror = () => rechazar(lector.error)
    lector.readAsDataURL(imagen)
  })

// El logo pide la sesión, así que no alcanza con un <img src="/api/...">.
export const useLogoEmpresa = (habilitado = true) =>
  useQuery({
    queryKey: ['empresa', 'logo'],
    queryFn: async () => {
      try {
        const res = await api.get<Blob>('/empresas/actual/logo', { responseType: 'blob' })
        return await comoDataUrl(res.data)
      } catch (error) {
        if (isAxiosError(error) && error.response?.status === 404) return null
        throw error
      }
    },
    enabled: habilitado,
    staleTime: Infinity,
  })
