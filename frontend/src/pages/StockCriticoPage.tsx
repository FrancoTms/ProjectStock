import { ShoppingBasket } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { AvisoError } from '@/components/AvisosFormulario'
import { CeldasStock } from '@/components/CeldasStock'
import { Buscador, FiltroCategoria, Paginas, Vacio } from '@/components/Listado'
import { PorLlegar } from '@/components/PorLlegar'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { nombreCompleto } from '@/lib/categorias'
import { usePermisos } from '@/lib/permisos'
import { leerFiltrosComunes } from '@/lib/productos'
import {
  aDireccionStock,
  type FiltrosCritico,
  type ProductoEnStock,
  useStockCritico,
} from '@/lib/stock'
import { useSucursalActiva } from '@/lib/sucursales'

function Fila({ producto }: { producto: ProductoEnStock }) {
  const { sucursales, unidadMedida } = producto
  return (
    <>
      <tr className="border-t align-top">
        <td className="py-3 pr-4">
          <span className="font-medium wrap-anywhere">{producto.nombre}</span>
          {producto.variante && (
            <span className="wrap-anywhere text-muted-foreground"> ({producto.variante})</span>
          )}
          <span className="block text-xs wrap-anywhere text-muted-foreground md:hidden">
            {producto.sku}
          </span>
          {producto.categoria && (
            <span className="block text-xs wrap-anywhere text-muted-foreground lg:hidden">
              {nombreCompleto(producto.categoria)}
            </span>
          )}
          {!sucursales.length && (
            <PorLlegar porLlegar={producto.porLlegar} unidad={unidadMedida} />
          )}
        </td>
        <td className="hidden py-3 pr-4 wrap-anywhere md:table-cell">{producto.sku}</td>
        <td className="hidden py-3 pr-4 wrap-anywhere lg:table-cell">
          {producto.categoria ? nombreCompleto(producto.categoria) : '—'}
        </td>
        {/* Con varias sucursales, el total no dice dónde falta: va en cada una. */}
        {!sucursales.length && <CeldasStock stock={producto} unidad={unidadMedida} alto="py-3" />}
      </tr>
      {sucursales.map((sucursal) => (
        <tr key={sucursal.id} className="bg-muted/40 align-top">
          <td className="py-2 pr-4 pl-5 wrap-anywhere">
            {sucursal.nombre}
            <PorLlegar porLlegar={sucursal.porLlegar} unidad={unidadMedida} />
          </td>
          <td className="hidden md:table-cell" />
          <td className="hidden lg:table-cell" />
          <CeldasStock stock={sucursal} unidad={unidadMedida} alto="py-2" />
        </tr>
      ))}
    </>
  )
}

// Los productos que hay que reponer, primero los más urgentes (HU-02-37).
export function StockCriticoPage() {
  const [params, setParams] = useSearchParams()
  const filtros = leerFiltrosComunes(params)
  const critico = useStockCritico(filtros)
  const { data: activa } = useSucursalActiva()
  const { data: mios } = usePermisos()
  const cambiar = (cambio: Partial<FiltrosCritico>) =>
    setParams(aDireccionStock({ ...filtros, pagina: 1, ...cambio }), { replace: true })
  const lista = critico.data
  const sinSucursal = activa?.disponibles.length === 0
  const hayFiltros = !!filtros.buscar || !!filtros.categoria

  return (
    <div className="mx-auto grid max-w-5xl gap-6 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-medium">Stock crítico</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Lo que hay que reponer
            {/* Con una sola sucursal no hace falta aclarar cuál es. */}
            {activa && activa.disponibles.length > 1 &&
              (activa.sucursal ? ` en ${activa.sucursal.nombre}` : ' en todas las sucursales')}
            , primero lo más urgente.
          </p>
        </div>
        {/* Cuánto comprar de cada uno (HU-02-38). */}
        {!!lista?.total && mios?.plan?.funciones.includes('REPOSICION') && (
          <Button asChild>
            <Link to="/stock/reposicion">
              <ShoppingBasket aria-hidden /> Armar lista de reposición
            </Link>
          </Button>
        )}
      </div>

      {critico.isPending && <p>Cargando…</p>}
      {critico.isError && (
        <AvisoError
          error={critico.error}
          generico="No pudimos cargar el listado. Probá de nuevo en unos minutos."
        />
      )}
      {lista && sinSucursal && (
        <Vacio
          titulo="Todavía no tenés una sucursal asignada"
          detalle="Pedile a un administrador que te asigne la tuya para ver qué le falta."
        />
      )}
      {lista && !sinSucursal && !lista.hayProductos && (
        <Vacio
          titulo="Todavía no hay productos activos"
          detalle="Cuando haya alguno, acá vas a ver los que tengas que reponer."
        />
      )}
      {lista?.hayProductos && !sinSucursal && !hayFiltros && lista.total === 0 && (
        <Vacio
          titulo="No hay nada para reponer"
          detalle="Un producto aparece acá cuando llega a su mínimo o se queda sin stock. El mínimo se define en Inventario."
        />
      )}
      {lista?.hayProductos && !sinSucursal && (hayFiltros || lista.total > 0) && (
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
                <p className="text-muted-foreground">
                  No hay productos para reponer con estos filtros.
                </p>
                <Button variant="outline" onClick={() => cambiar({ buscar: '', categoria: '' })}>
                  Quitar filtros
                </Button>
              </div>
            ) : (
              <>
                <table
                  aria-busy={critico.isPlaceholderData}
                  className={`w-full text-sm transition-opacity ${critico.isPlaceholderData ? 'opacity-60' : ''}`}
                >
                  <thead className="text-left align-bottom text-muted-foreground">
                    <tr>
                      <th className="py-2 font-normal">Producto</th>
                      <th className="hidden py-2 font-normal md:table-cell">SKU</th>
                      <th className="hidden py-2 font-normal lg:table-cell">Categoría</th>
                      <th className="py-2 pr-4 text-right font-normal">Stock</th>
                      <th className="hidden py-2 pr-4 text-right font-normal sm:table-cell">
                        Mínimo
                      </th>
                      <th className="hidden py-2 pr-4 text-right font-normal sm:table-cell">
                        Máximo
                      </th>
                      <th className="py-2 font-normal">Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lista.productos.map((producto) => (
                      <Fila key={producto.id} producto={producto} />
                    ))}
                  </tbody>
                </table>
                <Paginas lista={lista} onIr={(pagina) => cambiar({ pagina })} />
                <p className="text-sm text-muted-foreground">
                  Los mínimos y máximos se definen en{' '}
                  <Link to="/stock" className="underline">
                    Inventario
                  </Link>
                  .
                </p>
              </>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
