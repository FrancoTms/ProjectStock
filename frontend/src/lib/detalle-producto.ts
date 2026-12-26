import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import type { CategoriaDeProducto } from '@/lib/categorias'
import type { Lote, LoteMovido } from '@/lib/lotes'
import type { MarcaDeProducto } from '@/lib/marcas'
import type { Presentacion } from '@/lib/presentaciones'
import type { UnidadMedida } from '@/lib/productos'
import type { EntregaPorLlegar, Motivo, StockDeSucursal, TipoMovimiento } from '@/lib/stock'

// No vienen si no tiene permiso para ver los costos. null = sin costo cargado.
type Margen = { margen?: string | null }

export type VarianteDetallada = Margen & {
  id: string
  variante: string
  sku: string
  precioVenta: string
  codigosBarras: string[]
  presentaciones: Presentacion[]
}

// Lo que hay de un producto simple o de una de sus variantes.
export type StockDetallado = {
  id: string
  variante: string | null
  total: string
  // Del total (HU-02-42).
  reservado: string
  disponible: string
  // Primero lo que llega antes (HU-02-41). No suma en el total.
  porLlegar: EntregaPorLlegar[]
  sucursales: (StockDeSucursal & {
    // null = no lleva control de vencimiento (HU-02-39). Con sinLote, suman el stock.
    lotes: { lista: Lote[]; sinLote: string } | null
  })[]
}

export type ProductoDetallado = Margen & {
  id: string
  sku: string
  nombre: string
  descripcion: string | null
  unidadMedida: UnidadMedida
  precioVenta: string
  precioCosto?: string | null
  alicuotaIva: string | null
  imagen: string | null
  activo: boolean
  conVariantes: boolean
  controlaVencimiento: boolean
  categoria: CategoriaDeProducto | null
  marca: MarcaDeProducto | null
  codigosBarras: string[]
  // Con variantes, son de cada una.
  presentaciones: Presentacion[]
  variantes: VarianteDetallada[]
  // null = sin permiso para verlo.
  stock: StockDetallado[] | null
}

export type Movimiento = {
  id: string
  tipo: TipoMovimiento
  // + entra, - sale.
  cantidad: string
  stockResultante: string
  // Si se cargó por bulto (HU-02-09): 3 y "Caja x 12", como era en ese momento.
  bultos: number | null
  presentacion: string | null
  // De qué lotes fue (HU-02-39). Lo que falte para la cantidad fue sin lote.
  lotes: LoteMovido[]
  motivo: Motivo | null
  observacion: string | null
  // La operación original. null = no es de una transferencia.
  transferenciaId: string | null
  // El recuento que lo ajustó. null = no es de un recuento.
  recuentoId: string | null
  // El que anula. null = no es una anulación.
  anula: { tipo: TipoMovimiento; motivo: Motivo | null; creadoEn: string } | null
  // La que lo anuló. null = sigue vigente.
  anulacion: { autor: string; creadoEn: string } | null
  autor: string
  creadoEn: string
  variante: string | null
  sucursal: string
}

export type ListaMovimientos = {
  movimientos: Movimiento[]
  total: number
  pagina: number
  paginas: number
}

// Todo lo que se ve de un producto (HU-02-03). Con 'stock' se actualiza solo después de
// un movimiento, una edición o una baja.
export const useDetalleProducto = (id: string) =>
  useQuery({
    queryKey: ['stock', 'detalle', id],
    queryFn: async () => (await api.get<ProductoDetallado>(`/productos/${id}/detalle`)).data,
  })

// Los de todas sus sucursales y variantes, primero los últimos.
export const useMovimientos = (id: string, pagina: number) =>
  useQuery({
    queryKey: ['stock', 'movimientos', id, pagina],
    queryFn: async () =>
      (await api.get<ListaMovimientos>(`/productos/${id}/movimientos`, { params: { pagina } }))
        .data,
    // De otro producto no.
    placeholderData: (anterior, consulta) =>
      consulta?.queryKey[2] === id ? keepPreviousData(anterior) : undefined,
  })
