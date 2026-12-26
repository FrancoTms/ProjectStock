import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { CONDICIONES_IVA } from '@/lib/empresa'
import { crearFormato } from '@/lib/formato'
import { MONEDAS, REGLAS_STOCK, ZONAS_HORARIAS } from '@/lib/preferencias'
import { CODIGOS_UNIDAD, UNIDADES } from '@/lib/productos'
import { MOTIVOS } from '@/lib/stock'

type Valor = string | number | boolean | null | string[]

export type Cambio = {
  campo: string
  // Cómo se muestra el campo.
  nombre: string
  // null = no tenía o quedó sin valor.
  antes: Valor
  despues: Valor
}

export type Registro = {
  id: string
  // "Empleado" si fue la cuenta compartida.
  autor: string
  accion: string
  modulo: string
  entidad: string | null
  cambios: Cambio[]
  creadoEn: string
}

// Vacío = sin filtrar. Las fechas van sin hora: "2027-01-31".
export type FiltrosActividad = {
  usuario: string
  desde: string
  hasta: string
  modulo: string
  accion: string
}

type PaginaActividad = { registros: Registro[]; hayMas: boolean }

// Registro de actividad de la empresa (HU-01-31).
export const useActividad = (filtros: FiltrosActividad) =>
  useInfiniteQuery({
    queryKey: ['actividad', filtros],
    queryFn: async ({ pageParam }) =>
      (await api.get<PaginaActividad>('/auditoria', { params: { ...filtros, antesDe: pageParam } }))
        .data,
    initialPageParam: undefined as string | undefined,
    getNextPageParam: ({ registros, hayMas }) => (hayMas ? registros.at(-1)?.id : undefined),
    // Lo que se hizo en otra pantalla tiene que aparecer al volver.
    refetchOnMount: 'always',
  })

export type OpcionesActividad = {
  usuarios: { id: string; nombre: string }[]
  modulos: { codigo: string; nombre: string; acciones: { codigo: string; nombre: string }[] }[]
}

export const useOpcionesActividad = () =>
  useQuery({
    queryKey: ['actividad', 'filtros'],
    queryFn: async () => (await api.get<OpcionesActividad>('/auditoria/filtros')).data,
  })

// Los campos que se guardan con un código.
const TEXTOS: Record<string, Record<string, string>> = {
  condicionIva: CONDICIONES_IVA,
  moneda: MONEDAS,
  zonaHoraria: ZONAS_HORARIAS,
  stockNegativo: REGLAS_STOCK,
  motivo: MOTIVOS,
  unidadMedida: Object.fromEntries(CODIGOS_UNIDAD.map((c) => [c, UNIDADES[c].nombre])),
}

const cantidades = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 3 })

// importe: el de useFormato(), para mostrarlos en la moneda de la empresa.
export function textoDeValor(
  campo: string,
  valor: Valor,
  importe: (valor: string | number) => string,
) {
  if (valor === null) return ''
  if (campo === 'precioVenta') return importe(Number(valor))
  // Un monto fijo; si fue un porcentaje, llega como texto (HU-02-12).
  if (typeof valor === 'number' && ['aumento', 'descuento'].includes(campo)) return importe(valor)
  if (campo === 'fechaEstimada') return crearFormato().dia(String(valor))
  if (campo === 'alicuotaIva') return `${String(valor).replace('.', ',')} %`
  if (typeof valor === 'number' && campo.startsWith('stock')) return cantidades.format(valor)
  if (typeof valor === 'boolean') return valor ? 'Sí' : 'No'
  if (Array.isArray(valor)) return valor.join(', ')
  return TEXTOS[campo]?.[valor] ?? String(valor)
}

// En una lista larga (los permisos de un rol) importa qué se agregó y qué se quitó.
export function diferenciaDeListas({ antes, despues }: Cambio) {
  if (!Array.isArray(antes) || !Array.isArray(despues)) return null
  return {
    agregados: despues.filter((valor) => !antes.includes(valor)),
    quitados: antes.filter((valor) => !despues.includes(valor)),
  }
}
