import { ChevronDown, ChevronRight, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ConPermiso } from '@/components/ConPermiso'
import { Buscador, FiltroCategoria, Paginas } from '@/components/Listado'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { nombreCompleto } from '@/lib/categorias'
import { ESTILO_SELECT } from '@/lib/estilos'
import { mensajeDeError } from '@/lib/permisos'
import { formatearCantidad, type UnidadMedida } from '@/lib/productos'
import {
  aDireccionStock,
  CODIGOS_NIVEL,
  type FiltrosStock,
  leerFiltrosStock,
  type Nivel,
  NIVELES,
  type ProductoEnStock,
  useStock,
} from '@/lib/stock'
import { useSucursalActiva } from '@/lib/sucursales'

const SIN_FILTROS: FiltrosStock = { buscar: '', categoria: '', estado: '', pagina: 1 }

const EstadoStock = ({ nivel }: { nivel: Nivel }) => (
  <span
    className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${NIVELES[nivel].estilo}`}
  >
    {NIVELES[nivel].nombre}
  </span>
)

// Cantidad, mínimo y estado. En pantallas chicas el mínimo va debajo de la cantidad.
function CeldasStock({
  stock: { cantidad, minimo, nivel },
  unidad,
  alto,
}: {
  stock: { cantidad: string; minimo: string | null; nivel: Nivel }
  unidad: UnidadMedida
  alto: string
}) {
  const textoMinimo = minimo === null ? null : formatearCantidad(minimo, unidad)
  return (
    <>
      <td className={`${alto} pr-4 text-right tabular-nums`}>
        {formatearCantidad(cantidad, unidad)}
        {textoMinimo && (
          <span className="block text-xs text-muted-foreground sm:hidden">
            mínimo {textoMinimo}
          </span>
        )}
      </td>
      <td className={`hidden ${alto} pr-4 text-right tabular-nums sm:table-cell`}>
        {textoMinimo ?? <span className="text-muted-foreground">—</span>}
      </td>
      <td className={alto}>
        <EstadoStock nivel={nivel} />
      </td>
    </>
  )
}

function Fila({ producto, estado }: { producto: ProductoEnStock; estado: FiltrosStock['estado'] }) {
  const { sucursales, unidadMedida } = producto
  // null = no la tocó: se abre sola si lo que se filtró está en una sucursal y no
  // en el total.
  const [elegida, setElegida] = useState<boolean | null>(null)
  const abierta = elegida ?? (estado !== '' && producto.nivel !== estado)
  const paraReponer = sucursales.filter((s) => s.nivel !== 'normal').length
  const Flecha = abierta ? ChevronDown : ChevronRight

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
          {sucursales.length > 0 && (
            <button
              type="button"
              aria-expanded={abierta}
              className="mt-1 flex items-center gap-1 rounded-sm text-left text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
              onClick={() => setElegida(!abierta)}
            >
              <Flecha className="size-3.5 shrink-0" aria-hidden />
              <span>
                {sucursales.length} sucursales
                {paraReponer > 0 && ` · reponer en ${paraReponer}`}
                <span className="sr-only">
                  , {producto.nombre} {producto.variante}
                </span>
              </span>
            </button>
          )}
        </td>
        <td className="hidden py-3 pr-4 wrap-anywhere md:table-cell">{producto.sku}</td>
        <td className="hidden py-3 pr-4 wrap-anywhere lg:table-cell">
          {producto.categoria ? nombreCompleto(producto.categoria) : '—'}
        </td>
        <CeldasStock stock={producto} unidad={unidadMedida} alto="py-3" />
      </tr>
      {abierta &&
        sucursales.map((sucursal) => (
          <tr key={sucursal.id} className="bg-muted/40 align-top">
            <td className="py-2 pr-4 pl-5 wrap-anywhere">{sucursal.nombre}</td>
            <td className="hidden md:table-cell" />
            <td className="hidden lg:table-cell" />
            <CeldasStock stock={sucursal} unidad={unidadMedida} alto="py-2" />
          </tr>
        ))}
    </>
  )
}

function Vacio({ titulo, detalle }: { titulo: string; detalle: string }) {
  return (
    <Card>
      <CardContent className="grid justify-items-center gap-1 py-10 text-center">
        <p className="font-medium">{titulo}</p>
        <p className="text-muted-foreground">{detalle}</p>
      </CardContent>
    </Card>
  )
}

// Consulta de stock por sucursal (HU-02-23). El mínimo se define con HU-02-35.
export function InventarioPage() {
  const [params, setParams] = useSearchParams()
  const filtros = leerFiltrosStock(params)
  const stock = useStock(filtros)
  const { data: activa } = useSucursalActiva()
  const cambiar = (cambio: Partial<FiltrosStock>) =>
    // Con otro filtro se empieza de nuevo por la primera página.
    setParams(aDireccionStock({ ...filtros, pagina: 1, ...cambio }), { replace: true })
  const inventario = stock.data
  const sinSucursal = activa?.disponibles.length === 0
  const variasSucursales = (activa?.disponibles.length ?? 0) > 1
  const verTodas = variasSucursales && !activa?.sucursal

  return (
    <div className="mx-auto grid max-w-5xl gap-6 p-6">
      <div>
        <h1 className="text-xl font-medium">Inventario</h1>
        {/* Con una sola sucursal no hace falta aclarar cuál es. */}
        {variasSucursales && (
          <p className="mt-1 text-sm text-muted-foreground">
            {activa?.sucursal ? `Stock de ${activa.sucursal.nombre}` : 'Total de todas las sucursales'}
          </p>
        )}
      </div>

      {stock.isPending && <p>Cargando…</p>}
      {stock.isError && (
        <p role="alert" className="text-destructive">
          {mensajeDeError(
            stock.error,
            'No pudimos cargar el inventario. Probá de nuevo en unos minutos.',
          )}
        </p>
      )}
      {inventario && sinSucursal && (
        <Vacio
          titulo="Todavía no tenés una sucursal asignada"
          detalle="Pedile a un administrador que te asigne la tuya para ver su stock."
        />
      )}
      {inventario && !sinSucursal && !inventario.hayProductos && (
        <Card>
          <CardContent className="grid justify-items-center gap-4 py-10 text-center">
            <div className="grid gap-1">
              <p className="font-medium">Todavía no hay productos activos</p>
              <p className="text-muted-foreground">Cuando haya alguno, acá vas a ver su stock.</p>
            </div>
            <ConPermiso permisos={['productos.ver', 'productos.editar']}>
              <Button asChild>
                <Link to="/productos/nuevo">
                  <Plus aria-hidden /> Nuevo producto
                </Link>
              </Button>
            </ConPermiso>
          </CardContent>
        </Card>
      )}
      {inventario?.hayProductos && !sinSucursal && (
        <Card>
          <CardContent className="grid gap-4">
            <div className="flex flex-wrap items-end gap-3">
              <Buscador buscar={filtros.buscar} onBuscar={(buscar) => cambiar({ buscar })} />
              <FiltroCategoria
                categoria={filtros.categoria}
                onElegir={(categoria) => cambiar({ categoria })}
              />
              <div className="grid gap-2">
                <Label htmlFor="estado">Estado</Label>
                <select
                  id="estado"
                  className={ESTILO_SELECT}
                  value={filtros.estado}
                  onChange={(e) => cambiar({ estado: e.target.value as FiltrosStock['estado'] })}
                >
                  <option value="">Todos</option>
                  {CODIGOS_NIVEL.map((nivel) => (
                    <option key={nivel} value={nivel}>
                      {NIVELES[nivel].nombre}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {inventario.total === 0 ? (
              <div role="status" className="grid justify-items-center gap-3 py-8 text-center">
                <p className="text-muted-foreground">
                  {filtros.buscar
                    ? `No encontramos productos para "${filtros.buscar}" con estos filtros.`
                    : 'No hay productos con estos filtros.'}
                </p>
                <Button variant="outline" onClick={() => cambiar(SIN_FILTROS)}>
                  Quitar filtros
                </Button>
              </div>
            ) : (
              <>
                <table
                  aria-busy={stock.isPlaceholderData}
                  className={`w-full text-sm transition-opacity ${stock.isPlaceholderData ? 'opacity-60' : ''}`}
                >
                  <thead className="text-left align-bottom text-muted-foreground">
                    <tr>
                      <th className="py-2 font-normal">Producto</th>
                      <th className="hidden py-2 font-normal md:table-cell">SKU</th>
                      <th className="hidden py-2 font-normal lg:table-cell">Categoría</th>
                      <th className="py-2 pr-4 text-right font-normal">
                        {verTodas ? 'Stock total' : 'Stock'}
                      </th>
                      <th className="hidden py-2 pr-4 text-right font-normal sm:table-cell">
                        Mínimo
                      </th>
                      <th className="py-2 font-normal">Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {inventario.productos.map((producto) => (
                      // Con otro estado, las sucursales vuelven a abrirse o cerrarse solas.
                      <Fila
                        key={`${producto.id} ${filtros.estado}`}
                        producto={producto}
                        estado={filtros.estado}
                      />
                    ))}
                  </tbody>
                </table>
                <Paginas lista={inventario} onIr={(pagina) => cambiar({ pagina })} />
              </>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
