import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { api } from '@/lib/api'
import { descargarConDatos } from '@/lib/descargas'
import type { UnidadMedida } from '@/lib/productos'

// Etiquetas con código y precio (HU-02-22).

// Los mismos topes que el backend (etiquetas.dto.ts).
export const MAXIMO_PRODUCTOS = 500
export const MAXIMO_ETIQUETAS = 2000

// Las medidas están en backend/src/productos/etiquetas/formatos.ts. porHoja: sin esto, es
// un rollo.
export const FORMATOS = {
  A4_38X21: { nombre: '38 × 21 mm (65 por hoja)', porHoja: 65 },
  A4_70X37: { nombre: '70 × 37 mm (24 por hoja)', porHoja: 24 },
  A4_99X38: { nombre: '99 × 38 mm (14 por hoja)', porHoja: 14 },
  ROLLO_40X25: { nombre: '40 × 25 mm', porHoja: null },
  ROLLO_50X25: { nombre: '50 × 25 mm', porHoja: null },
  ROLLO_60X40: { nombre: '60 × 40 mm', porHoja: null },
  ROLLO_100X50: { nombre: '100 × 50 mm', porHoja: null },
} as const

export type Formato = keyof typeof FORMATOS

export type Papel = 'A4' | 'ROLLO'

export const formatosDe = (papel: Papel) =>
  (Object.keys(FORMATOS) as Formato[]).filter((formato) => formato.startsWith(`${papel}_`))

export type ProductoAEtiquetar = {
  id: string
  sku: string
  nombre: string
  variante: string | null
  unidadMedida: UnidadMedida
  precioVenta: string
  // El que va en la etiqueta. null = hay que generarle uno.
  codigo: string | null
}

const RUTA = '/productos/etiquetas'

export const useProductosAEtiquetar = (buscar: string) =>
  useQuery({
    queryKey: ['productos', 'etiquetas', buscar],
    queryFn: async () =>
      (await api.get<ProductoAEtiquetar[]>(`${RUTA}/productos`, { params: { buscar } })).data,
    enabled: !!buscar,
    placeholderData: (anterior) => (buscar ? anterior : undefined),
  })

// El que se abrió desde su detalle; con variantes, todas.
export const useProductoElegido = (producto: string) =>
  useQuery({
    queryKey: ['productos', 'etiquetas', 'elegido', producto],
    queryFn: async () =>
      (await api.get<ProductoAEtiquetar[]>(`${RUTA}/productos`, { params: { producto } })).data,
    enabled: !!producto,
    // El precio pudo cambiar desde la última vez.
    gcTime: 0,
    refetchOnWindowFocus: false,
  })

export const buscarParaEtiquetar = async (codigo: string) =>
  (await api.get<ProductoAEtiquetar>(`${RUTA}/por-codigo`, { params: { codigo } })).data

export function useGenerarCodigos() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (productoIds: string[]) =>
      (await api.post<ProductoAEtiquetar[]>(`${RUTA}/codigos`, { productoIds })).data,
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['productos'] }),
  })
}

export const useImprimirEtiquetas = () =>
  useMutation({
    mutationFn: (pedido: {
      formato: Formato
      productos: { productoId: string; cantidad: number }[]
    }) => descargarConDatos(`${RUTA}/pdf`, 'etiquetas.pdf', pedido),
  })

// Los que rechazó el backend, y por qué.
export function productosRechazados(error: unknown) {
  if (!isAxiosError<{ codigo?: string; productoIds?: string[] }>(error)) return undefined
  const { codigo, productoIds } = error.response?.data ?? {}
  return productoIds && { codigo, productoIds }
}
