import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import type { ProductoEscaneado } from '@/lib/escaneo'
import { leerDia } from '@/lib/movimientos'
import { leerId, type UnidadMedida } from '@/lib/productos'
import { type TipoMerma, TIPOS_MERMA } from '@/lib/stock'

export type TotalMermas = {
  // Una por cada unidad de medida: los kilos no se suman con las unidades.
  cantidades: { unidadMedida: UnidadMedida; cantidad: string }[]
  // A costo del momento. No vienen si no tiene permiso para ver los costos.
  importe?: string
  // Cuántas no suman al importe porque el producto no tenía costo.
  sinCosto?: number
}

// Los tipos y las sucursales vienen solo si tuvieron alguna.
type Mermas = {
  total: TotalMermas
  porTipo: (TotalMermas & { tipo: TipoMerma })[]
  porSucursal: (TotalMermas & { id: string; nombre: string })[]
}

// Vacío = sin filtrar. Las fechas van sin hora: "2027-01-31".
export type FiltrosMermas = {
  // El id. Solo si arriba se ven todas.
  sucursal: string
  tipo: TipoMerma | ''
  desde: string
  hasta: string
}

export const SIN_FILTROS: FiltrosMermas = { sucursal: '', tipo: '', desde: '', hasta: '' }

export const CODIGOS_MERMA = Object.keys(TIPOS_MERMA) as TipoMerma[]

// Los filtros van en la dirección. Lo que no es válido se ignora.
export const leerFiltrosMermas = (params: URLSearchParams): FiltrosMermas => ({
  sucursal: leerId(params, 'sucursal'),
  tipo: CODIGOS_MERMA.find((tipo) => tipo === params.get('tipo')) ?? '',
  desde: leerDia(params, 'desde'),
  hasta: leerDia(params, 'hasta'),
})

export const aDireccionMermas = (filtros: FiltrosMermas) =>
  new URLSearchParams(Object.entries(filtros).filter(([, valor]) => valor))

// Cuánto se perdió en la sucursal elegida en la barra superior o en todas (HU-02-26).
// Con 'stock' se actualiza solo después de registrar una.
export const useMermas = (filtros: FiltrosMermas, habilitado: boolean) =>
  useQuery({
    queryKey: ['stock', 'mermas', filtros],
    queryFn: async () => (await api.get<Mermas>('/stock/mermas', { params: filtros })).data,
    enabled: habilitado,
    // Mientras llega lo nuevo queda lo anterior, sin parpadeos.
    placeholderData: keepPreviousData,
  })

// Los primeros que coinciden, con lo que hay en esa sucursal.
export const useProductosParaMerma = (sucursalId: string, buscar: string) =>
  useQuery({
    queryKey: ['stock', 'para-merma', sucursalId, buscar],
    queryFn: async () =>
      (
        await api.get<ProductoEscaneado[]>('/stock/mermas/productos', {
          params: { sucursalId, buscar },
        })
      ).data,
    enabled: !!buscar,
    placeholderData: (anterior) => (buscar ? anterior : undefined),
  })
