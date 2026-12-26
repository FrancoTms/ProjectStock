import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { descargar } from '@/lib/descargas'
import { leerId, type UnidadMedida } from '@/lib/productos'

export type Valores = {
  costo: string
  venta: string
  // Negativa si se vende por debajo del costo.
  ganancia: string
}

// id null = los que no tienen categoría o marca.
export type GrupoValorizado = Valores & { id: string | null; nombre: string }

type Valorizacion = {
  total: Valores
  porSucursal: GrupoValorizado[]
  porCategoria: GrupoValorizado[]
  porMarca: GrupoValorizado[]
  // Cuántos suman y, de esos, cuántos están inactivos.
  productos: number
  inactivos: number
  // Cuántos no suman.
  sinCosto: number
  negativos: number
}

// Los mismos que el backend (valorizacion.dto.ts).
export type MotivoAparte = 'SIN_COSTO' | 'NEGATIVO'

type ProductoAparte = {
  id: string
  // El que se abre: en una variante, el del producto que la agrupa.
  productoId: string
  nombre: string
  variante: string | null
  sku: string
  unidadMedida: UnidadMedida
  activo: boolean
  cantidad: string
  // Solo si se ven varias sucursales juntas: lo de arriba es el total.
  sucursales: { id: string; nombre: string; cantidad: string }[]
}

type ListaAparte = {
  productos: ProductoAparte[]
  total: number
  pagina: number
  paginas: number
}

// Cómo se agrupa. El primero es el que rige si no se elige otro.
export const VISTAS = {
  categoria: 'Categoría',
  marca: 'Marca',
  sucursal: 'Sucursal',
} as const

export type Vista = keyof typeof VISTAS

// Los ids. Vacío = sin filtrar.
export type FiltrosValorizacion = {
  // Solo si arriba se ven todas.
  sucursal: string
  // Una principal incluye sus subcategorías.
  categoria: string
  marca: string
}

export const SIN_FILTROS: FiltrosValorizacion = { sucursal: '', categoria: '', marca: '' }

// Los filtros y la vista van en la dirección. Lo que no es válido se ignora.
export const leerFiltrosValorizacion = (params: URLSearchParams): FiltrosValorizacion => ({
  sucursal: leerId(params, 'sucursal'),
  categoria: leerId(params, 'categoria'),
  marca: leerId(params, 'marca'),
})

export const leerVista = (params: URLSearchParams): Vista =>
  (Object.keys(VISTAS) as Vista[]).find((vista) => vista === params.get('ver')) ?? 'categoria'

export function aDireccionValorizacion(filtros: FiltrosValorizacion, vista: Vista) {
  const params = new URLSearchParams(Object.entries(filtros).filter(([, valor]) => valor))
  if (vista !== 'categoria') params.set('ver', vista)
  return params
}

// Cuánto vale el stock de la sucursal elegida en la barra superior o de todas (HU-02-44).
export const useValorizacion = (filtros: FiltrosValorizacion, habilitado: boolean) =>
  useQuery({
    queryKey: ['stock', 'valorizacion', filtros],
    queryFn: async () =>
      (await api.get<Valorizacion>('/stock/valorizacion', { params: filtros })).data,
    enabled: habilitado,
    // Mientras llega lo nuevo queda lo anterior, sin parpadeos.
    placeholderData: keepPreviousData,
  })

// Los que no suman en ese total.
export const useAparte = (motivo: MotivoAparte, filtros: FiltrosValorizacion, pagina: number) =>
  useQuery({
    queryKey: ['stock', 'valorizacion', 'aparte', motivo, filtros, pagina],
    queryFn: async () =>
      (
        await api.get<ListaAparte>('/stock/valorizacion/aparte', {
          params: { ...filtros, motivo, pagina },
        })
      ).data,
    placeholderData: keepPreviousData,
  })

export const useExportarValorizacion = () =>
  useMutation({
    mutationFn: (filtros: FiltrosValorizacion) =>
      descargar('/stock/valorizacion/excel', 'valorizacion.xlsx', filtros),
  })
