import { Link } from 'react-router-dom'
import type { Movimiento } from '@/lib/detalle-producto'
import { MOTIVOS, TIPOS_MOVIMIENTO } from '@/lib/stock'

// Qué fue un movimiento. Si es de una transferencia o de un recuento, lo abre (HU-02-29).
export function QueMovimiento({
  movimiento: { motivo, tipo, transferenciaId, recuentoId },
}: {
  movimiento: Pick<Movimiento, 'motivo' | 'tipo' | 'transferenciaId' | 'recuentoId'>
}) {
  if (transferenciaId) {
    return (
      <Link to={`/stock/transferencias/${transferenciaId}`} className="underline">
        {TIPOS_MOVIMIENTO[tipo]}
      </Link>
    )
  }
  const texto = `${TIPOS_MOVIMIENTO[tipo]}${motivo ? `: ${MOTIVOS[motivo].toLowerCase()}` : ''}`
  if (recuentoId) {
    return (
      <Link to={`/stock/recuentos/${recuentoId}`} className="underline">
        {texto}
      </Link>
    )
  }
  return texto
}
