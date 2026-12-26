import { useState } from 'react'
import { Link } from 'react-router-dom'
import { AvisoError } from '@/components/AvisosFormulario'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { formatearCantidad } from '@/lib/productos'
import { conVariante } from '@/lib/stock'
import { type FiltrosValorizacion, type MotivoAparte, useAparte } from '@/lib/valorizacion'

const TEXTOS: Record<MotivoAparte, { titulo: string; detalle: string }> = {
  SIN_COSTO: {
    titulo: 'Sin costo cargado',
    detalle: 'No suman en ningún total. Cargales el costo para incluirlos.',
  },
  NEGATIVO: {
    titulo: 'Con stock negativo',
    detalle: 'No restan del total. Revisá sus movimientos o ajustá el stock.',
  },
}

// Los que no suman en la valorización (HU-02-44).
export function ProductosAparte({
  motivo,
  filtros,
}: {
  motivo: MotivoAparte
  filtros: FiltrosValorizacion
}) {
  const [pedida, setPedida] = useState(1)
  const { data, error, isPending, isError, isPlaceholderData } = useAparte(motivo, filtros, pedida)
  const { titulo, detalle } = TEXTOS[motivo]
  const idTitulo = `aparte-${motivo}`

  return (
    <section aria-labelledby={idTitulo}>
      <Card>
        <CardContent className="grid gap-4">
          <div>
            <h2 id={idTitulo} className="font-medium">
              {titulo}
              {data && ` (${data.total})`}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">{detalle}</p>
          </div>
          {isPending && <p>Cargando…</p>}
          {isError && (
            <AvisoError
              error={error}
              generico="No pudimos cargar estos productos. Probá de nuevo en unos minutos."
            />
          )}
          {data && (
            <ul
              aria-busy={isPlaceholderData}
              className={`text-sm transition-opacity ${isPlaceholderData ? 'opacity-60' : ''}`}
            >
              {data.productos.map((producto) => (
                <li
                  key={producto.id}
                  className="flex items-start justify-between gap-4 border-t py-3"
                >
                  <div className="wrap-anywhere">
                    <Link
                      to={`/productos/${producto.productoId}`}
                      className="font-medium hover:underline"
                    >
                      {conVariante(producto)}
                    </Link>
                    <span className="block text-xs text-muted-foreground">
                      {producto.sku}
                      {!producto.activo && ' · Inactivo'}
                    </span>
                    {producto.sucursales.map(({ id, nombre, cantidad }) => (
                      <span key={id} className="block text-xs text-muted-foreground">
                        {nombre}: {formatearCantidad(cantidad, producto.unidadMedida)}
                      </span>
                    ))}
                  </div>
                  <span className="shrink-0 tabular-nums">
                    {formatearCantidad(producto.cantidad, producto.unidadMedida)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {data && data.paginas > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
              <p role="status" className="text-muted-foreground">
                Página {data.pagina} de {data.paginas}
              </p>
              <nav aria-label={`Páginas: ${titulo.toLowerCase()}`} className="flex gap-2">
                <Button
                  variant="outline"
                  disabled={data.pagina === 1}
                  onClick={() => setPedida(data.pagina - 1)}
                >
                  Anterior
                </Button>
                <Button
                  variant="outline"
                  disabled={data.pagina === data.paginas}
                  onClick={() => setPedida(data.pagina + 1)}
                >
                  Siguiente
                </Button>
              </nav>
            </div>
          )}
        </CardContent>
      </Card>
    </section>
  )
}
