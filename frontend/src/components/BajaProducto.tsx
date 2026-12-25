import { useQuery } from '@tanstack/react-query'
import { AvisoError } from '@/components/AvisosFormulario'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import {
  type CambioEstado,
  formatearCantidad,
  type ProductoListado,
  type StockRestante,
} from '@/lib/productos'

// Confirma la baja de un producto y, si todavía tiene stock, muestra cuánto queda en
// cada sucursal (HU-02-05).
export function BajaProducto({
  producto,
  cambio,
  onCancelar,
}: {
  producto: ProductoListado
  cambio: CambioEstado
  onCancelar: () => void
}) {
  const { id, nombre, unidadMedida, variantes } = producto
  const stock = useQuery({
    // Con 'stock' se actualiza sola después de un movimiento.
    queryKey: ['stock', 'restante', id],
    queryFn: async () =>
      (await api.get<StockRestante>(`/productos/${id}/stock-restante`)).data,
    // Siempre lo que hay ahora.
    gcTime: 0,
  })
  const { sucursales = [], enOtras = false } = stock.data ?? {}
  const tieneStock = sucursales.length > 0 || enOtras

  return (
    <div
      role="group"
      aria-label={`Desactivar ${nombre}`}
      className="grid gap-3 rounded-lg bg-muted p-3 text-sm"
    >
      <div className="grid gap-1">
        <p className="font-medium wrap-anywhere">
          ¿Desactivar {nombre}
          {variantes.length > 0 && ' y todas sus variantes'}?
        </p>
        <p>
          Deja de aparecer en el inventario y en las búsquedas habituales. Se conserva su historial
          y lo podés reactivar.
        </p>
      </div>
      {stock.isPending && <p>Revisando si tiene stock…</p>}
      {stock.isError && (
        <AvisoError
          error={stock.error}
          generico="No pudimos revisar si tiene stock. Probá de nuevo en unos minutos."
        />
      )}
      {tieneStock && (
        <div role="alert" className="grid gap-1 text-amber-900">
          <p className="font-medium">Todavía tiene stock:</p>
          <ul className="list-disc pl-5 wrap-anywhere">
            {sucursales.map((sucursal) => (
              <li key={sucursal.id}>
                {sucursal.nombre}: {formatearCantidad(sucursal.cantidad, unidadMedida)}
                {sucursal.variantes.length > 0 &&
                  ` (${sucursal.variantes
                    .map((v) => `${v.variante}: ${formatearCantidad(v.cantidad, unidadMedida)}`)
                    .join('; ')})`}
              </li>
            ))}
            {enOtras && (
              <li>
                {sucursales.length > 0 ? 'También hay' : 'Hay'} en sucursales que no podés consultar
              </li>
            )}
          </ul>
          <p>Esa cantidad queda guardada, pero no se puede ajustar hasta que lo reactives.</p>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="destructive"
          disabled={!stock.isSuccess || cambio.isPending}
          onClick={() =>
            cambio.mutate({ id, activo: false, ...(tieneStock && { aunqueTengaStock: true }) })
          }
        >
          {cambio.isPending
            ? 'Desactivando…'
            : tieneStock
              ? 'Desactivar igual'
              : 'Sí, desactivar'}
        </Button>
        <Button size="sm" variant="ghost" disabled={cambio.isPending} onClick={onCancelar}>
          Cancelar
        </Button>
      </div>
    </div>
  )
}
