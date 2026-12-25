import { type EstadoRecuento as Estado, ESTADOS_RECUENTO } from '@/lib/recuentos'

export function EstadoRecuento({ estado }: { estado: Estado }) {
  const { nombre, estilo } = ESTADOS_RECUENTO[estado]
  return (
    <span
      className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${estilo}`}
    >
      {nombre}
    </span>
  )
}
