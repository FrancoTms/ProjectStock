import { type EstadoTransferencia as Estado, ESTADOS_TRANSFERENCIA } from '@/lib/transferencias'

export function EstadoTransferencia({ estado }: { estado: Estado }) {
  const { nombre, estilo } = ESTADOS_TRANSFERENCIA[estado]
  return (
    <span
      className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${estilo}`}
    >
      {nombre}
    </span>
  )
}
