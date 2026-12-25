import { ArrowLeft } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { AvisoError } from '@/components/AvisosFormulario'
import { EstadoStock } from '@/components/CeldasStock'
import { Buscador, FiltroCategoria, Paginas, Vacio } from '@/components/Listado'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { usePermisos } from '@/lib/permisos'
import { useFormato } from '@/lib/preferencias'
import { formatearCantidad, leerFiltrosComunes } from '@/lib/productos'
import {
  aDireccionStock,
  type AlertaDeStock,
  conVariante,
  type FiltrosCritico,
  useAlertasStock,
} from '@/lib/stock'
import { useSucursalActiva } from '@/lib/sucursales'

function Fila({
  alerta: { producto, sucursal, cantidad, minimo, nivel, desde },
  conSucursal,
  conEnlace,
}: {
  alerta: AlertaDeStock
  conSucursal: boolean
  conEnlace: boolean
}) {
  const formato = useFormato()
  const nombre = conVariante(producto)
  const fecha = formato.fecha(desde, true)
  const textoMinimo = formatearCantidad(minimo, producto.unidadMedida)
  return (
    <tr className="border-t align-top">
      <td className="py-3 pr-4 wrap-anywhere">
        {conEnlace ? (
          <Link to={`/productos/${producto.id}`} className="font-medium hover:underline">
            {nombre}
          </Link>
        ) : (
          <span className="font-medium">{nombre}</span>
        )}
        <span className="block text-xs text-muted-foreground">
          {producto.sku}
          {conSucursal && ` · ${sucursal}`}
        </span>
        <span className="block text-xs text-muted-foreground md:hidden">Desde el {fecha}</span>
      </td>
      <td className="py-3 pr-4 text-right tabular-nums">
        {formatearCantidad(cantidad, producto.unidadMedida)}
        <span className="block text-xs text-muted-foreground sm:hidden">mínimo {textoMinimo}</span>
      </td>
      <td className="hidden py-3 pr-4 text-right tabular-nums sm:table-cell">{textoMinimo}</td>
      <td className="hidden py-3 pr-4 md:table-cell">{fecha}</td>
      <td className="py-3">
        <EstadoStock cantidad={cantidad} nivel={nivel} />
      </td>
    </tr>
  )
}

// Alertas de stock mínimo activas (HU-02-36). Se resuelven solas cuando el stock se
// recupera: no hay nada que marcar.
export function AlertasStockPage() {
  const [params, setParams] = useSearchParams()
  const filtros = leerFiltrosComunes(params)
  const alertas = useAlertasStock(filtros)
  const { data: activa } = useSucursalActiva()
  const { puede } = usePermisos()
  const cambiar = (cambio: Partial<FiltrosCritico>) =>
    setParams(aDireccionStock({ ...filtros, pagina: 1, ...cambio }), { replace: true })
  const lista = alertas.data
  const sinSucursal = activa?.disponibles.length === 0
  const variasSucursales = (activa?.disponibles.length ?? 0) > 1
  const hayFiltros = !!filtros.buscar || !!filtros.categoria

  return (
    <div className="mx-auto grid max-w-5xl gap-6 p-6">
      <div>
        <Link
          to="/stock"
          className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden /> Inventario
        </Link>
        <h1 className="text-xl font-medium">Alertas de stock mínimo</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Productos
          {/* Con una sola sucursal no hace falta aclarar cuál es. */}
          {variasSucursales &&
            (activa?.sucursal ? ` de ${activa.sucursal.nombre}` : ' de todas las sucursales')}{' '}
          que llegaron al mínimo. Cada alerta se resuelve sola cuando el stock se recupera.
        </p>
      </div>

      {alertas.isPending && <p>Cargando…</p>}
      {alertas.isError && (
        <AvisoError
          error={alertas.error}
          generico="No pudimos cargar las alertas. Probá de nuevo en unos minutos."
        />
      )}
      {lista && sinSucursal && (
        <Vacio
          titulo="Todavía no tenés una sucursal asignada"
          detalle="Pedile a un administrador que te asigne la tuya para ver sus alertas."
        />
      )}
      {lista && !sinSucursal && !hayFiltros && lista.total === 0 && (
        <Vacio
          titulo="No hay alertas activas"
          detalle="Se genera una cuando un movimiento deja un producto en su mínimo o por debajo. El mínimo se define en Inventario."
        />
      )}
      {lista && !sinSucursal && (hayFiltros || lista.total > 0) && (
        <Card>
          <CardContent className="grid gap-4">
            <div className="flex flex-wrap items-end gap-3">
              <Buscador buscar={filtros.buscar} onBuscar={(buscar) => cambiar({ buscar })} />
              <FiltroCategoria
                categoria={filtros.categoria}
                onElegir={(categoria) => cambiar({ categoria })}
              />
            </div>
            {lista.total === 0 ? (
              <div role="status" className="grid justify-items-center gap-3 py-8 text-center">
                <p className="text-muted-foreground">No hay alertas con estos filtros.</p>
                <Button variant="outline" onClick={() => cambiar({ buscar: '', categoria: '' })}>
                  Quitar filtros
                </Button>
              </div>
            ) : (
              <>
                <table
                  aria-busy={alertas.isPlaceholderData}
                  className={`w-full text-sm transition-opacity ${alertas.isPlaceholderData ? 'opacity-60' : ''}`}
                >
                  <thead className="text-left align-bottom text-muted-foreground">
                    <tr>
                      <th className="py-2 font-normal">Producto</th>
                      <th className="py-2 pr-4 text-right font-normal">Stock</th>
                      <th className="hidden py-2 pr-4 text-right font-normal sm:table-cell">
                        Mínimo
                      </th>
                      <th className="hidden py-2 pr-4 font-normal md:table-cell">Desde</th>
                      <th className="py-2 font-normal">Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lista.alertas.map((alerta) => (
                      <Fila
                        key={`${alerta.producto.sku} ${alerta.sucursal}`}
                        alerta={alerta}
                        conSucursal={variasSucursales && !activa?.sucursal}
                        conEnlace={puede('productos.ver')}
                      />
                    ))}
                  </tbody>
                </table>
                <Paginas
                  lista={lista}
                  uno="alerta"
                  varios="alertas"
                  onIr={(pagina) => cambiar({ pagina })}
                />
              </>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
