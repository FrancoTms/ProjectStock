import { Plus } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { usePermisos } from '@/lib/permisos'

// El listado llega con HU-02-02.
export function ProductosPage() {
  const { puede } = usePermisos()
  return (
    <div className="mx-auto grid max-w-5xl gap-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-medium">Productos</h1>
        {puede('productos.editar') && (
          <Button asChild>
            <Link to="/productos/nuevo">
              <Plus aria-hidden /> Nuevo producto
            </Link>
          </Button>
        )}
      </div>
      <p className="text-muted-foreground">El listado de productos todavía está en desarrollo.</p>
    </div>
  )
}
