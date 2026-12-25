import { Plus } from 'lucide-react'
import { AvisoError } from '@/components/AvisosFormulario'
import { Buscador } from '@/components/Listado'
import { Button } from '@/components/ui/button'
import { conVariante } from '@/lib/stock'

type Producto = { id: string; sku: string; nombre: string; variante: string | null }

// Para agregar a una lista sin lector: los primeros que coinciden con lo que se escribe.
export function AgregarProductos<T extends Producto>({
  buscar,
  onBuscar,
  resultado: { data, error, isError },
  detalle = (producto) => producto.sku,
  deshabilitado,
  onAgregar,
}: {
  buscar: string
  onBuscar: (texto: string) => void
  resultado: { data?: T[]; error: unknown; isError: boolean }
  // Lo que se lee abajo del nombre.
  detalle?: (producto: T) => string
  deshabilitado: boolean
  onAgregar: (producto: T) => void
}) {
  return (
    <div className="grid gap-2">
      <Buscador buscar={buscar} onBuscar={onBuscar} />
      {isError && (
        <AvisoError
          error={error}
          generico="No pudimos buscar los productos. Probá de nuevo en unos minutos."
        />
      )}
      {buscar && data?.length === 0 && (
        <p role="status" className="text-sm text-muted-foreground">
          Ningún producto activo coincide.
        </p>
      )}
      {buscar && !!data?.length && (
        <ul className="grid rounded-lg border text-sm">
          {data.map((producto) => (
            <li
              key={producto.id}
              className="flex items-center gap-3 border-t px-3 py-2 first:border-t-0"
            >
              <span className="min-w-0 flex-1 wrap-anywhere">
                {conVariante(producto)}
                <span className="block text-xs text-muted-foreground">{detalle(producto)}</span>
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={deshabilitado}
                aria-label={`Agregar ${conVariante(producto)}`}
                onClick={() => onAgregar(producto)}
              >
                <Plus aria-hidden /> Agregar
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
