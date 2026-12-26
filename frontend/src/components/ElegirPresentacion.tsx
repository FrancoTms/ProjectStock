import { ESTILO_SELECT } from '@/lib/estilos'
import { nombrePresentacion, type Presentacion } from '@/lib/presentaciones'
import { UNIDADES, type UnidadMedida } from '@/lib/productos'

// En qué se escribe la cantidad: en la unidad del producto o en uno de sus bultos
// (HU-02-09). Si no tiene ninguno, solo dice la unidad.
export function ElegirPresentacion({
  presentaciones,
  elegida,
  unidad,
  de,
  onElegir,
}: {
  presentaciones: Presentacion[]
  // null = en la unidad del producto.
  elegida: Presentacion | null
  unidad: UnidadMedida
  // De qué producto es, para los lectores de pantalla.
  de: string
  onElegir: (presentacion: Presentacion | null) => void
}) {
  const { por } = UNIDADES[unidad]
  if (!presentaciones.length) return <span className="text-muted-foreground">{por}</span>
  return (
    <select
      className={`${ESTILO_SELECT} max-w-40 shrink-0`}
      aria-label={`En qué se cuenta ${de}`}
      value={elegida?.id ?? ''}
      onChange={(e) => onElegir(presentaciones.find((p) => p.id === e.target.value) ?? null)}
    >
      <option value="">{por}</option>
      {presentaciones.map((p) => (
        <option key={p.id} value={p.id}>
          {nombrePresentacion(p, unidad)}
        </option>
      ))}
    </select>
  )
}
