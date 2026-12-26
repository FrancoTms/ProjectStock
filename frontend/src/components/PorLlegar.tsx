import { Truck } from 'lucide-react'
import { useFormato } from '@/lib/preferencias'
import { formatearCantidad, type UnidadMedida } from '@/lib/productos'
import type { ResumenPorLlegar } from '@/lib/stock'

// Qué día se espera una entrega. Las atrasadas se destacan (HU-02-41).
export function LlegadaEstimada({
  fechaEstimada,
  atrasada,
}: {
  fechaEstimada: string | null
  atrasada: boolean
}) {
  const formato = useFormato()
  if (!fechaEstimada) return <span className="text-muted-foreground">Sin fecha</span>
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      {formato.dia(fechaEstimada)}
      {atrasada && (
        <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-800">
          Atrasada
        </span>
      )}
    </span>
  )
}

// Lo que está en camino, debajo del nombre: todavía no es stock.
export function PorLlegar({
  porLlegar,
  unidad,
}: {
  porLlegar: ResumenPorLlegar | null
  unidad: UnidadMedida
}) {
  const formato = useFormato()
  if (!porLlegar) return null
  const { cantidad, entregas, fechaEstimada, atrasada } = porLlegar
  const dia = fechaEstimada && formato.dia(fechaEstimada)
  let cuando = ''
  if (dia && atrasada) {
    // Con varias, puede que las demás estén a tiempo.
    cuando =
      entregas > 1
        ? ` en ${entregas} entregas · Hay atraso desde el ${dia}`
        : ` · Atrasada: se esperaba el ${dia}`
  } else if (dia) cuando = entregas > 1 ? ` · desde el ${dia}` : ` · el ${dia}`
  return (
    <span className={`mt-0.5 flex items-start gap-1 text-xs ${atrasada ? 'text-red-800' : ''}`}>
      <Truck
        className={`mt-0.5 size-3 shrink-0 ${atrasada ? '' : 'text-muted-foreground'}`}
        aria-hidden
      />
      <span className="wrap-anywhere">
        Por llegar: {formatearCantidad(cantidad, unidad)}
        {cuando}
      </span>
    </span>
  )
}
