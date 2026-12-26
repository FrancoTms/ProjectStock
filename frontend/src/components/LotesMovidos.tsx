import type { LoteMovido } from '@/lib/lotes'
import { useFormato } from '@/lib/preferencias'
import { formatearCantidad, type UnidadMedida } from '@/lib/productos'

// De qué lotes fue algo que se movió, debajo de lo que sea (HU-02-39). Sin lotes, nada.
export function LotesMovidos({
  movido: { cantidad, lotes },
  unidad,
}: {
  movido: { cantidad: string; lotes: LoteMovido[] }
  unidad: UnidadMedida
}) {
  const formato = useFormato()
  if (!lotes.length) return null
  const total = Math.abs(Number(cantidad))
  return lotes.map(({ codigo, vencimiento, cantidad: suya }) => {
    const movida = Math.abs(Number(suya))
    return (
      <span
        key={`${codigo} ${vencimiento}`}
        className="block text-xs wrap-anywhere text-muted-foreground"
      >
        Lote {codigo}, vence {formato.dia(vencimiento)}
        {movida !== total && `: ${formatearCantidad(movida, unidad)}`}
      </span>
    )
  })
}
