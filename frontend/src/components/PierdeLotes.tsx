import { Button } from '@/components/ui/button'

// Pide confirmar que se dejan de controlar los vencimientos de un producto que tiene lotes
// con stock (HU-02-39).
export function PierdeLotes({
  mensaje,
  guardando,
  onGuardar,
  onVolver,
}: {
  // Cuántos son.
  mensaje: string
  guardando: boolean
  onGuardar: () => void
  onVolver: () => void
}) {
  return (
    <div role="alert" className="grid gap-3 rounded-lg bg-amber-50 p-4 text-sm text-amber-900">
      <div className="grid gap-1">
        <p className="font-medium wrap-anywhere">{mensaje}. Todavía no guardamos nada.</p>
        <p>La cantidad en stock no cambia, y los movimientos anteriores siguen en el historial.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={guardando} onClick={onVolver}>
          Seguir controlándolo
        </Button>
        <Button type="button" variant="destructive" disabled={guardando} onClick={onGuardar}>
          {guardando ? 'Guardando…' : 'Dejar de controlarlo'}
        </Button>
      </div>
    </div>
  )
}
