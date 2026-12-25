import { Link } from 'react-router-dom'
import type { Movimiento } from '@/lib/detalle-producto'
import { MOTIVOS, TIPOS_MOVIMIENTO } from '@/lib/stock'

// Qué fue un movimiento. Si es de una transferencia, la abre (HU-02-29).
export function QueMovimiento({
  movimiento: { motivo, tipo, transferenciaId },
}: {
  movimiento: Pick<Movimiento, 'motivo' | 'tipo' | 'transferenciaId'>
}) {
  if (transferenciaId) {
    return (
      <Link to={`/stock/transferencias/${transferenciaId}`} className="underline">
        {TIPOS_MOVIMIENTO[tipo]}
      </Link>
    )
  }
  return (
    <>
      {TIPOS_MOVIMIENTO[tipo]}
      {motivo && `: ${MOTIVOS[motivo].toLowerCase()}`}
    </>
  )
}
