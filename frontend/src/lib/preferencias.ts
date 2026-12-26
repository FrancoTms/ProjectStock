import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { useEmpresaActual } from '@/lib/empresa'
import { crearFormato } from '@/lib/formato'
import { useUsuarioActual } from '@/lib/usuario'

// Las mismas opciones que acepta el backend (editar-preferencias.dto.ts).
export const MONEDAS = {
  ARS: 'Peso argentino (ARS)',
  BOB: 'Boliviano (BOB)',
  BRL: 'Real brasileño (BRL)',
  CLP: 'Peso chileno (CLP)',
  COP: 'Peso colombiano (COP)',
  USD: 'Dólar estadounidense (USD)',
  EUR: 'Euro (EUR)',
  PYG: 'Guaraní (PYG)',
  MXN: 'Peso mexicano (MXN)',
  PEN: 'Sol peruano (PEN)',
  UYU: 'Peso uruguayo (UYU)',
} as const

export const ZONAS_HORARIAS = {
  'America/Argentina/Buenos_Aires': 'Argentina',
  'America/La_Paz': 'Bolivia',
  'America/Sao_Paulo': 'Brasil (San Pablo)',
  'America/Santiago': 'Chile (Santiago)',
  'America/Bogota': 'Colombia',
  'America/Guayaquil': 'Ecuador (Guayaquil)',
  'Europe/Madrid': 'España (Madrid)',
  'America/New_York': 'Estados Unidos (Nueva York)',
  'America/Mexico_City': 'México (Ciudad de México)',
  'America/Asuncion': 'Paraguay',
  'America/Lima': 'Perú',
  'America/Montevideo': 'Uruguay',
} as const

export const REGLAS_STOCK = {
  NO_PERMITIR: 'No permitir',
  PERMITIR_CON_AVISO: 'Permitir con aviso',
} as const

export type Moneda = keyof typeof MONEDAS
export type ZonaHoraria = keyof typeof ZONAS_HORARIAS
export type ReglaStock = keyof typeof REGLAS_STOCK

export type Preferencias = {
  moneda: Moneda
  zonaHoraria: ZonaHoraria
  stockNegativo: ReglaStock
  // Con cuánta anticipación se avisa que vence un lote (HU-02-40).
  diasAvisoVencimiento: number
  // false = ya hay productos con precio u operaciones.
  monedaEditable: boolean
}

export const usePreferencias = () =>
  useQuery({
    queryKey: ['empresa', 'preferencias'],
    queryFn: async () => (await api.get<Preferencias>('/empresas/actual/preferencias')).data,
  })

// Fechas e importes según las preferencias de la empresa (HU-01-19). Toda pantalla
// con sesión los muestra con esto. Sin empresa todavía, usa la hora del dispositivo.
export function useFormato() {
  const { data: usuario } = useUsuarioActual()
  const { data: empresa, isLoading } = useEmpresaActual(!!usuario?.negocioId)
  return crearFormato({
    moneda: empresa?.moneda,
    zonaHoraria: empresa?.zonaHoraria,
    // Para no mostrar por un instante la hora de otra zona.
    cargando: !usuario || isLoading,
  })
}
