import { ArrowLeft } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { AvisoError } from '@/components/AvisosFormulario'
import { Buscador, FiltroCategoria, Paginas, Vacio } from '@/components/Listado'
import { LlegadaEstimada } from '@/components/PorLlegar'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { usePermisos } from '@/lib/permisos'
import { formatearCantidad, leerFiltrosComunes } from '@/lib/productos'
import { aDireccionStock, conVariante, type FiltrosCritico, usePorLlegar } from '@/lib/stock'
import { useSucursalActiva } from '@/lib/sucursales'

type Entrega = NonNullable<ReturnType<typeof usePorLlegar>['data']>['entregas'][number]

function Fila({
  entrega: { producto, cantidad, origen, sucursal, transferenciaId, fechaEstimada, atrasada },
  conSucursal,
  conEnlace,
}: {
  entrega: Entrega
  conSucursal: boolean
  conEnlace: boolean
}) {
  const nombre = conVariante(producto)
  const deDonde = (
    <Link to={`/stock/transferencias/${transferenciaId}`} className="hover:underline">
      <span className="sr-only">Transferencia de </span>
      {origen}
      {conSucursal && (
        <>
          {' '}
          <span aria-hidden>→</span>
          <span className="sr-only">a</span> {sucursal}
        </>
      )}
    </Link>
  )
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
        <span className="block text-xs text-muted-foreground">{producto.sku}</span>
        <span className="block text-xs sm:hidden">{deDonde}</span>
      </td>
      <td className="py-3 pr-4 text-right tabular-nums">
        {formatearCantidad(cantidad, producto.unidadMedida)}
      </td>
      <td className="hidden py-3 pr-4 wrap-anywhere sm:table-cell">{deDonde}</td>
      <td className="py-3">
        <LlegadaEstimada fechaEstimada={fechaEstimada} atrasada={atrasada} />
      </td>
    </tr>
  )
}

// Lo que está en camino y cuándo llega (HU-02-41): por ahora, las transferencias en
// tránsito. Suma al stock recién cuando se recibe.
export function PorLlegarPage() {
  const [params, setParams] = useSearchParams()
  const filtros = leerFiltrosComunes(params)
  const porLlegar = usePorLlegar(filtros)
  const { data: activa } = useSucursalActiva()
  const { puede } = usePermisos()
  const cambiar = (cambio: Partial<FiltrosCritico>) =>
    setParams(aDireccionStock({ ...filtros, pagina: 1, ...cambio }), { replace: true })
  const lista = porLlegar.data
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
        <h1 className="text-xl font-medium">Productos por llegar</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Lo que está en camino
          {/* Con una sola sucursal no hace falta aclarar cuál es. */}
          {variasSucursales &&
            (activa?.sucursal ? ` a ${activa.sucursal.nombre}` : ' a todas las sucursales')}
          , primero lo que llega antes. Se suma al stock cuando se recibe.
        </p>
      </div>

      {porLlegar.isPending && <p>Cargando…</p>}
      {porLlegar.isError && (
        <AvisoError
          error={porLlegar.error}
          generico="No pudimos cargar lo que está por llegar. Probá de nuevo en unos minutos."
        />
      )}
      {lista && sinSucursal && (
        <Vacio
          titulo="Todavía no tenés una sucursal asignada"
          detalle="Pedile a un administrador que te asigne la tuya para ver qué le está por llegar."
        />
      )}
      {lista && !sinSucursal && !hayFiltros && lista.total === 0 && (
        <Vacio
          titulo="No hay nada por llegar"
          detalle="Cuando otra sucursal envíe mercadería, la vas a ver acá hasta que se reciba."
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
            {lista.atrasadas > 0 && (
              <p role="status" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
                {lista.atrasadas === 1
                  ? 'Hay 1 entrega atrasada: tendría que haber llegado.'
                  : `Hay ${lista.atrasadas} entregas atrasadas: tendrían que haber llegado.`}
              </p>
            )}
            {lista.total === 0 ? (
              <div role="status" className="grid justify-items-center gap-3 py-8 text-center">
                <p className="text-muted-foreground">No hay nada por llegar con estos filtros.</p>
                <Button variant="outline" onClick={() => cambiar({ buscar: '', categoria: '' })}>
                  Quitar filtros
                </Button>
              </div>
            ) : (
              <>
                <table
                  aria-busy={porLlegar.isPlaceholderData}
                  className={`w-full text-sm transition-opacity ${porLlegar.isPlaceholderData ? 'opacity-60' : ''}`}
                >
                  <thead className="text-left align-bottom text-muted-foreground">
                    <tr>
                      <th className="py-2 font-normal">Producto</th>
                      <th className="py-2 pr-4 text-right font-normal">Por llegar</th>
                      <th className="hidden py-2 pr-4 font-normal sm:table-cell">
                        {variasSucursales && !activa?.sucursal ? 'Desde y hacia' : 'Desde'}
                      </th>
                      <th className="py-2 font-normal">Llegada estimada</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lista.entregas.map((entrega) => (
                      <Fila
                        key={`${entrega.transferenciaId} ${entrega.producto.sku}`}
                        entrega={entrega}
                        conSucursal={variasSucursales && !activa?.sucursal}
                        conEnlace={puede('productos.ver')}
                      />
                    ))}
                  </tbody>
                </table>
                <Paginas
                  lista={lista}
                  uno="entrega"
                  varios="entregas"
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
