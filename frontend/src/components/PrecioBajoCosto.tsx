import { Button } from '@/components/ui/button'

// Pide confirmar un precio de venta que queda por debajo del costo (HU-02-11).
export function PrecioBajoCosto({
  variantes,
  guardando,
  onGuardar,
  onRevisar,
}: {
  // Cuáles son. Vacío = un producto simple.
  variantes: string[]
  guardando: boolean
  onGuardar: () => void
  onRevisar: () => void
}) {
  return (
    <div role="alert" className="grid gap-3 rounded-lg bg-amber-50 p-4 text-sm text-amber-900">
      <div className="grid gap-1">
        <p className="font-medium">
          El precio de venta queda por debajo del costo. Todavía no guardamos nada.
        </p>
        {variantes.length > 0 && (
          <p className="wrap-anywhere">
            {variantes.length === 1 ? 'En la variante' : 'En las variantes'} {variantes.join(', ')}.
          </p>
        )}
        <p>Si lo guardás así, vas a perder plata en cada venta.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={guardando} onClick={onRevisar}>
          Revisar el precio
        </Button>
        <Button type="button" variant="destructive" disabled={guardando} onClick={onGuardar}>
          {guardando ? 'Guardando…' : 'Guardar igual'}
        </Button>
      </div>
    </div>
  )
}
