import { Link } from 'react-router-dom'
import { LotesMovidos } from '@/components/LotesMovidos'
import type { Movimiento } from '@/lib/detalle-producto'
import { useFormato } from '@/lib/preferencias'
import type { UnidadMedida } from '@/lib/productos'
import { MOTIVOS, TIPOS_MOVIMIENTO } from '@/lib/stock'

const textoDe = ({ motivo, tipo }: Pick<Movimiento, 'motivo' | 'tipo'>) =>
  `${TIPOS_MOVIMIENTO[tipo]}${motivo ? `: ${MOTIVOS[motivo].toLowerCase()}` : ''}`

// Qué fue un movimiento. Si es de una transferencia o de un recuento, lo abre (HU-02-29).
// Si se cargó por bulto, dice cuántos (HU-02-09). Si se anuló, o anula a otro, dice cuándo fue el otro (HU-02-30).
export function QueMovimiento({
  movimiento,
  unidad,
}: {
  movimiento: Pick<
    Movimiento,
    | 'motivo'
    | 'tipo'
    | 'transferenciaId'
    | 'recuentoId'
    | 'anula'
    | 'anulacion'
    | 'bultos'
    | 'presentacion'
    | 'lotes'
    | 'cantidad'
  >
  unidad: UnidadMedida
}) {
  const formato = useFormato()
  const { transferenciaId, recuentoId, anula, anulacion, bultos, presentacion } = movimiento
  const lotes = <LotesMovidos movido={movimiento} unidad={unidad} />
  if (transferenciaId) {
    return (
      <>
        <Link to={`/stock/transferencias/${transferenciaId}`} className="underline">
          {textoDe(movimiento)}
        </Link>
        {lotes}
      </>
    )
  }
  if (recuentoId) {
    return (
      <>
        <Link to={`/stock/recuentos/${recuentoId}`} className="underline">
          {textoDe(movimiento)}
        </Link>
        {lotes}
      </>
    )
  }
  return (
    <>
      <span className={anulacion ? 'line-through' : undefined}>{textoDe(movimiento)}</span>
      {bultos !== null && (
        <span className="block text-xs text-muted-foreground">
          {bultos} × {presentacion}
        </span>
      )}
      {lotes}
      {anulacion && (
        <span className="block text-xs text-amber-900">
          Anulado el {formato.fecha(anulacion.creadoEn, true)} por {anulacion.autor}
        </span>
      )}
      {anula && (
        <span className="block text-xs text-muted-foreground">
          de {textoDe(anula).toLowerCase()}, del {formato.fecha(anula.creadoEn, true)}
        </span>
      )}
    </>
  )
}
