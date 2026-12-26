import { type EstadoTransferencia as Estado, ESTADOS_TRANSFERENCIA } from '@/lib/transferencias'

// conDiferencias: llegó menos de lo que se envió (HU-02-32).
export function EstadoTransferencia({
  estado,
  conDiferencias = false,
}: {
  estado: Estado
  conDiferencias?: boolean
}) {
  const { nombre, estilo } = conDiferencias
    ? { nombre: 'Recibida con diferencias', estilo: 'bg-orange-100 text-orange-900' }
    : ESTADOS_TRANSFERENCIA[estado]
  return (
    <span
      className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${conDiferencias ? '' : 'whitespace-nowrap'} ${estilo}`}
    >
      {nombre}
    </span>
  )
}
