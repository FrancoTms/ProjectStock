import { useQuery } from '@tanstack/react-query'
import type { Operacion } from '@/lib/ajustes'
import { api } from '@/lib/api'
import { formatearCantidad, leerCantidad, type UnidadMedida } from '@/lib/productos'

// Lotes y fechas de vencimiento (HU-02-39).

export type Lote = {
  id: string
  codigo: string
  // Un día sin hora: "2027-01-31".
  vencimiento: string
  cantidad: string
  // Su fecha ya pasó.
  vencido: boolean
}

// De qué lotes fue algo que se movió.
export type LoteMovido = Pick<Lote, 'codigo' | 'vencimiento' | 'cantidad'>

type LotesDeProducto = {
  controlaVencimiento: boolean
  // Primero el que vence antes. Con sinLote, suman el stock.
  lotes: Lote[]
  sinLote: string
}

// Para sacar de lo que no tiene lote. El mismo que el backend (lotes.ts).
export const SIN_LOTE = 'SIN_LOTE'

// El mismo que el backend (lotes.dto.ts).
export const MAXIMO_LOTES = 20

// Los que hay de un producto en una sucursal.
export const useLotes = (productoId: string, sucursalId: string) =>
  useQuery({
    queryKey: ['stock', 'lotes', productoId, sucursalId],
    queryFn: async () =>
      (await api.get<LotesDeProducto>('/stock/lotes', { params: { productoId, sucursalId } }))
        .data,
  })

// Uno de los que entran, como se escribe.
export type LoteEscrito = {
  codigo: string
  vencimiento: string
  // Con un solo lote no se pide: es todo lo que entra.
  texto: string
}

export const LOTE_VACIO: LoteEscrito = { codigo: '', vencimiento: '', texto: '' }

// Qué hace un ajuste con el stock. null = todavía no se sabe o queda igual.
export function sentidoDe(operacion: Operacion, actual: number, queda: number | null) {
  if (operacion === 'SUMAR') return 'entra'
  if (operacion === 'RESTAR') return 'sale'
  if (queda === null || queda === actual) return null
  return queda > actual ? 'entra' : 'sale'
}

// Sin los errores de redondeo de 0,1 + 0,2.
export const redondear = (cantidad: number) => Number(cantidad.toFixed(3))

// Lo que se manda, o por qué todavía no se puede. total: lo que entra, en la unidad del
// producto.
export function leerLotes(escritos: LoteEscrito[], total: number, unidad: UnidadMedida) {
  const uno = escritos.length === 1
  const lotes = escritos.map(({ codigo, vencimiento, texto }) => ({
    codigo: codigo.trim(),
    vencimiento,
    cantidad: uno ? total : (leerCantidad(texto) ?? 0),
  }))
  if (lotes.some((l) => !l.codigo || !l.vencimiento)) {
    return { lotes, error: 'Completá el lote y la fecha de vencimiento' }
  }
  // El calendario deja escribir un año a medias: "0027".
  if (lotes.some((l) => !l.vencimiento.startsWith('20'))) {
    return { lotes, error: 'Revisá el año del vencimiento' }
  }
  if (lotes.some((l) => !l.cantidad)) {
    return { lotes, error: 'Ingresá cuánto entra de cada lote' }
  }
  if (unidad === 'UNIDAD' && lotes.some((l) => !Number.isInteger(l.cantidad))) {
    return { lotes, error: 'La cantidad de cada lote tiene que ser un número entero' }
  }
  const codigos = lotes.map((l) => l.codigo.toLowerCase())
  if (new Set(codigos).size < codigos.length) {
    return { lotes, error: 'Hay un lote repetido' }
  }
  const suma = redondear(lotes.reduce((s, l) => s + l.cantidad, 0))
  if (suma !== total) {
    return {
      lotes,
      error: `Los lotes suman ${formatearCantidad(suma, unidad)} y entran ${formatearCantidad(total, unidad)}`,
    }
  }
  return { lotes, error: undefined }
}
