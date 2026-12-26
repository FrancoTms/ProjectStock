import { useId } from 'react'
import { Label } from '@/components/ui/label'
import { ESTILO_SELECT } from '@/lib/estilos'
import { SIN_LOTE, useLotes } from '@/lib/lotes'
import { useFormato } from '@/lib/preferencias'
import { formatearCantidad, type UnidadMedida } from '@/lib/productos'

// De qué lote sale (HU-02-39). Si no se elige, primero el que vence antes.
export function ElegirLote({
  productoId,
  sucursalId,
  unidad,
  sale,
  elegido,
  onElegir,
}: {
  productoId: string
  sucursalId: string
  unidad: UnidadMedida
  // En la unidad del producto. null = todavía no se escribió.
  sale: number | null
  // "" = sin elegir.
  elegido: string
  onElegir: (loteId: string) => void
}) {
  const id = useId()
  const formato = useFormato()
  const { data } = useLotes(productoId, sucursalId)
  if (!data?.controlaVencimiento) return null
  const { lotes } = data
  const sinLote = Number(data.sinLote)
  const hay =
    elegido === SIN_LOTE ? sinLote : Number(lotes.find((l) => l.id === elegido)?.cantidad ?? 0)
  return (
    <div className="grid justify-items-start gap-1">
      <Label htmlFor={`${id}-lote`}>De qué lote sale</Label>
      <select
        id={`${id}-lote`}
        className={`${ESTILO_SELECT} max-w-full`}
        value={elegido}
        onChange={(e) => onElegir(e.target.value)}
      >
        <option value="">Primero el que vence antes</option>
        {lotes.map((l) => (
          <option key={l.id} value={l.id}>
            {l.codigo} · {l.vencido ? 'venció' : 'vence'} {formato.dia(l.vencimiento)} ·{' '}
            {formatearCantidad(l.cantidad, unidad)}
          </option>
        ))}
        {sinLote > 0 && (
          <option value={SIN_LOTE}>Sin lote · {formatearCantidad(sinLote, unidad)}</option>
        )}
      </select>
      {elegido && sale !== null && sale > hay && (
        <p role="alert" className="text-sm text-destructive">
          Ahí hay {formatearCantidad(hay, unidad)}: elegí otro o dejá que salga primero el que
          vence antes.
        </p>
      )}
    </div>
  )
}
