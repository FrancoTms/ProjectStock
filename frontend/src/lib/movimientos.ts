import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { api } from '@/lib/api'
import type { Movimiento } from '@/lib/detalle-producto'
import { leerFiltrosComunes, leerId, type UnidadMedida } from '@/lib/productos'
import { TIPOS_MOVIMIENTO, type TipoMovimiento } from '@/lib/stock'

export type MovimientoDeEmpresa = Omit<Movimiento, 'variante'> & {
  producto: {
    // El que se abre: en una variante, el que la agrupa.
    id: string
    nombre: string
    variante: string | null
    sku: string
    unidadMedida: UnidadMedida
  }
}

export type HistorialMovimientos = {
  movimientos: MovimientoDeEmpresa[]
  total: number
  pagina: number
  paginas: number
  // El que se eligió en el filtro; null = ninguno en particular.
  producto: { id: string; nombre: string; variante: string | null } | null
}

// Vacío = sin filtrar. Las fechas van sin hora: "2027-01-31".
export type FiltrosMovimientos = {
  buscar: string
  // El id. Se llega desde el detalle de un producto.
  producto: string
  // El id. Solo si arriba se ven todas.
  sucursal: string
  tipo: TipoMovimiento | ''
  // El id.
  usuario: string
  desde: string
  hasta: string
  pagina: number
}

export const SIN_FILTROS: FiltrosMovimientos = {
  buscar: '',
  producto: '',
  sucursal: '',
  tipo: '',
  usuario: '',
  desde: '',
  hasta: '',
  pagina: 1,
}

export const CODIGOS_TIPO = Object.keys(TIPOS_MOVIMIENTO) as TipoMovimiento[]

function leerDia(params: URLSearchParams, campo: string) {
  const dia = params.get(campo) ?? ''
  // "2027-02-30" tiene el formato, pero no existe.
  const existe =
    /^\d{4}-\d{2}-\d{2}$/.test(dia) &&
    new Date(`${dia}T00:00:00Z`).getTime() &&
    new Date(`${dia}T00:00:00Z`).toISOString().startsWith(dia)
  return existe ? dia : ''
}

// Los filtros van en la dirección, como en el inventario. Lo que no es válido se ignora.
export function leerFiltrosMovimientos(params: URLSearchParams): FiltrosMovimientos {
  const { buscar, pagina } = leerFiltrosComunes(params)
  return {
    buscar,
    pagina,
    producto: leerId(params, 'producto'),
    sucursal: leerId(params, 'sucursal'),
    tipo: CODIGOS_TIPO.find((tipo) => tipo === params.get('tipo')) ?? '',
    usuario: leerId(params, 'usuario'),
    desde: leerDia(params, 'desde'),
    hasta: leerDia(params, 'hasta'),
  }
}

export function aDireccionMovimientos({ pagina, ...filtros }: FiltrosMovimientos) {
  const params = new URLSearchParams(Object.entries(filtros).filter(([, valor]) => valor))
  if (pagina > 1) params.set('pagina', String(pagina))
  return params
}

// Entradas y salidas de la sucursal elegida en la barra superior o de todas
// (HU-02-29). Con 'stock' se actualiza solo después de un movimiento.
export const useHistorial = (filtros: FiltrosMovimientos, habilitado: boolean) =>
  useQuery({
    queryKey: ['stock', 'historial', filtros],
    queryFn: async () =>
      (await api.get<HistorialMovimientos>('/stock/movimientos', { params: filtros })).data,
    enabled: habilitado,
    // Mientras llega lo nuevo queda lo anterior, sin parpadeos.
    placeholderData: keepPreviousData,
  })

// Quiénes movieron stock en sus sucursales.
export const useUsuariosConMovimientos = () =>
  useQuery({
    queryKey: ['stock', 'historial', 'usuarios'],
    queryFn: async () =>
      (await api.get<{ id: string; nombre: string }[]>('/stock/movimientos/usuarios')).data,
  })

// Descarga en Excel todos los que coinciden, no solo los de la página.
export const useExportarMovimientos = () =>
  useMutation({
    mutationFn: async (filtros: FiltrosMovimientos) => {
      try {
        const { data } = await api.get<Blob>('/stock/movimientos/excel', {
          params: filtros,
          responseType: 'blob',
        })
        const url = URL.createObjectURL(data)
        const enlace = document.createElement('a')
        enlace.href = url
        enlace.download = 'movimientos.xlsx'
        enlace.click()
        // Algunos navegadores la leen recién después del clic.
        setTimeout(() => URL.revokeObjectURL(url), 60_000)
      } catch (error) {
        // El mensaje también llega como archivo: se lee para poder mostrarlo.
        if (isAxiosError(error) && error.response?.data instanceof Blob) {
          error.response.data = await error.response.data
            .text()
            .then(JSON.parse)
            .catch(() => undefined)
        }
        throw error
      }
    },
  })
