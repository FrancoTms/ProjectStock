import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Pencil, Plus } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { Buscador, FiltroCategoria, Paginas } from '@/components/Listado'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { nombreCompleto } from '@/lib/categorias'
import { ESTILO_SELECT } from '@/lib/estilos'
import { mensajeDeError, usePermisos } from '@/lib/permisos'
import { useFormato } from '@/lib/preferencias'
import {
  aDireccion,
  type EstadoListado,
  type FiltrosProductos,
  formatearCantidad,
  leerFiltros,
  type ProductoListado,
  type UnidadMedida,
  useProductos,
} from '@/lib/productos'
import { useSucursalActiva } from '@/lib/sucursales'
import { Aviso } from '@/pages/PerfilPage'

const SIN_FILTROS = { buscar: '', categoria: '', estado: 'activos', stock: '', pagina: 1 } as const

type Cambiar = (cambio: Partial<FiltrosProductos>) => void

function Filtros({
  filtros,
  verStock,
  onCambiar,
}: {
  filtros: FiltrosProductos
  verStock: boolean
  onCambiar: Cambiar
}) {
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Buscador buscar={filtros.buscar} onBuscar={(buscar) => onCambiar({ buscar })} />
      <FiltroCategoria
        categoria={filtros.categoria}
        onElegir={(categoria) => onCambiar({ categoria })}
      />
      <div className="grid gap-2">
        <Label htmlFor="estado">Estado</Label>
        <select
          id="estado"
          className={ESTILO_SELECT}
          value={filtros.estado}
          onChange={(e) => onCambiar({ estado: e.target.value as FiltrosProductos['estado'] })}
        >
          <option value="activos">Activos</option>
          <option value="inactivos">Inactivos</option>
          <option value="todos">Todos</option>
        </select>
      </div>
      {verStock && (
        <div className="grid gap-2">
          <Label htmlFor="stock">Stock</Label>
          <select
            id="stock"
            className={ESTILO_SELECT}
            value={filtros.stock}
            onChange={(e) => onCambiar({ stock: e.target.value as FiltrosProductos['stock'] })}
          >
            <option value="">Todos</option>
            <option value="con">Con stock</option>
            <option value="sin">Sin stock</option>
            <option value="bajo">Bajo</option>
            <option value="critico">Crítico</option>
          </select>
        </div>
      )}
    </div>
  )
}

function ColumnaOrdenable({
  orden,
  filtros,
  onCambiar,
  className = '',
  children,
}: {
  orden: FiltrosProductos['orden']
  filtros: FiltrosProductos
  onCambiar: Cambiar
  className?: string
  children: ReactNode
}) {
  const elegida = filtros.orden === orden
  const descendente = filtros.direccion === 'desc'
  const Flecha = descendente ? ArrowDown : ArrowUp
  return (
    <th
      className={`py-2 font-normal ${className}`}
      aria-sort={elegida ? (descendente ? 'descending' : 'ascending') : undefined}
    >
      <button
        type="button"
        className={`inline-flex items-center gap-1 rounded-sm outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 ${elegida ? 'text-foreground' : ''}`}
        onClick={() => onCambiar({ orden, direccion: elegida && !descendente ? 'desc' : 'asc' })}
      >
        {children}
        {elegida && <Flecha className="size-3.5 shrink-0" aria-hidden />}
      </button>
    </th>
  )
}

function Cantidad({ stock, unidad }: { stock: string | null; unidad: UnidadMedida }) {
  if (stock === null) return '—'
  return (
    <span className={Number(stock) <= 0 ? 'font-medium text-destructive' : undefined}>
      {Number(stock) === 0 ? 'Sin stock' : formatearCantidad(stock, unidad)}
    </span>
  )
}

const Estado = ({ activo }: { activo: boolean }) =>
  activo ? 'Activo' : <span className="text-muted-foreground">Inactivo</span>

function Fila({
  producto,
  verStock,
  puedeEditar,
}: {
  producto: ProductoListado
  verStock: boolean
  puedeEditar: boolean
}) {
  const formato = useFormato()
  const { search } = useLocation()
  const { precio, variantes, unidadMedida } = producto
  // null = no la tocó: se abre sola si los filtros encontraron una variante.
  const [elegida, setElegida] = useState<boolean | null>(null)
  const abierta = elegida ?? variantes.some((v) => v.encontrada)
  const Flecha = abierta ? ChevronDown : ChevronRight

  return (
    <>
      <tr className="border-t align-top">
        <td className="py-3 pr-4">
          <span className="font-medium wrap-anywhere">{producto.nombre}</span>
          <span className="block text-xs wrap-anywhere text-muted-foreground sm:hidden">
            {producto.sku}
            {!producto.activo && ' · Inactivo'}
          </span>
          {producto.categoria && (
            <span className="block text-xs wrap-anywhere text-muted-foreground md:hidden">
              {nombreCompleto(producto.categoria)}
            </span>
          )}
          {variantes.length > 0 && (
            <button
              type="button"
              aria-expanded={abierta}
              className="mt-1 flex items-center gap-1 rounded-sm text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
              onClick={() => setElegida(!abierta)}
            >
              <Flecha className="size-3.5" aria-hidden />
              {variantes.length} {variantes.length === 1 ? 'variante' : 'variantes'}
              <span className="sr-only"> de {producto.nombre}</span>
            </button>
          )}
        </td>
        <td className="hidden py-3 pr-4 wrap-anywhere sm:table-cell">{producto.sku}</td>
        <td className="hidden py-3 pr-4 wrap-anywhere md:table-cell">
          {producto.categoria ? nombreCompleto(producto.categoria) : '—'}
        </td>
        <td className="py-3 pr-4 text-right tabular-nums">
          {precio.desde === precio.hasta ? (
            formato.importe(precio.desde)
          ) : (
            <>
              <span className="text-muted-foreground">desde </span>
              {formato.importe(precio.desde)}
            </>
          )}
        </td>
        {verStock && (
          <td className="py-3 text-right tabular-nums sm:pr-4">
            <Cantidad stock={producto.stock} unidad={unidadMedida} />
          </td>
        )}
        <td className="hidden py-3 sm:table-cell">
          <Estado activo={producto.activo} />
        </td>
        {puedeEditar && (
          <td className="py-3 pl-2 text-right">
            <Button size="icon-xs" variant="ghost" title="Editar" asChild>
              <Link
                to={`/productos/${producto.id}/editar`}
                state={{ listado: search }}
                aria-label={`Editar ${producto.nombre}`}
              >
                <Pencil aria-hidden />
              </Link>
            </Button>
          </td>
        )}
      </tr>
      {abierta &&
        variantes.map((variante) => (
          <tr key={variante.id} className="bg-muted/40 align-top">
            <td className="py-2 pr-4 pl-5">
              <span className={`wrap-anywhere ${variante.encontrada ? 'font-medium' : ''}`}>
                {variante.variante}
              </span>
              {variante.encontrada && (
                <span className="ml-2 text-xs whitespace-nowrap text-primary">Coincide</span>
              )}
              <span className="block text-xs wrap-anywhere text-muted-foreground sm:hidden">
                {variante.sku}
              </span>
            </td>
            <td className="hidden py-2 pr-4 wrap-anywhere sm:table-cell">{variante.sku}</td>
            <td className="hidden md:table-cell" />
            <td className="py-2 pr-4 text-right tabular-nums">
              {formato.importe(variante.precioVenta)}
            </td>
            {verStock && (
              <td className="py-2 text-right tabular-nums sm:pr-4">
                <Cantidad stock={variante.stock} unidad={unidadMedida} />
              </td>
            )}
            <td className="hidden py-2 sm:table-cell">
              <Estado activo={variante.activo} />
            </td>
            {puedeEditar && <td />}
          </tr>
        ))}
    </>
  )
}

function BotonNuevo() {
  const { search } = useLocation()
  return (
    <Button asChild>
      <Link to="/productos/nuevo" state={{ listado: search }}>
        <Plus aria-hidden /> Nuevo producto
      </Link>
    </Button>
  )
}

// Listado y búsqueda de productos (HU-02-02). Falta la marca (HU-02-07).
export function ProductosPage() {
  const permisos = usePermisos()
  const verStock = permisos.puede('stock.ver')
  const puedeEditar = permisos.puede('productos.editar')
  const { guardado } = (useLocation().state as EstadoListado) ?? {}
  const [params, setParams] = useSearchParams()
  const filtros = leerFiltros(params, verStock)
  const productos = useProductos(filtros, permisos.isSuccess)
  const { data: activa } = useSucursalActiva(verStock)
  const cambiar: Cambiar = (cambio) =>
    // Con otro filtro u otro orden se empieza de nuevo por la primera página.
    setParams(aDireccion({ ...filtros, pagina: 1, ...cambio }), { replace: true })
  const lista = productos.data
  const variasSucursales = (activa?.disponibles.length ?? 0) > 1

  return (
    <div className="mx-auto grid max-w-5xl gap-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-medium">Productos</h1>
        {puedeEditar && lista?.hayProductos !== false && <BotonNuevo />}
      </div>

      {guardado && <Aviso>{`Guardamos los cambios de ${guardado}.`}</Aviso>}
      {productos.isPending && <p>Cargando…</p>}
      {productos.isError && (
        <p role="alert" className="text-destructive">
          {mensajeDeError(
            productos.error,
            'No pudimos cargar los productos. Probá de nuevo en unos minutos.',
          )}
        </p>
      )}
      {lista && !lista.hayProductos && (
        <Card>
          <CardContent className="grid justify-items-center gap-4 py-10 text-center">
            <div className="grid gap-1">
              <p className="font-medium">Todavía no hay productos cargados</p>
              <p className="text-muted-foreground">
                {puedeEditar
                  ? 'Cargá el primero para empezar a controlar su stock.'
                  : 'Pedile a un administrador que cargue el primero.'}
              </p>
            </div>
            {puedeEditar && <BotonNuevo />}
          </CardContent>
        </Card>
      )}
      {lista?.hayProductos && (
        <Card>
          <CardContent className="grid gap-4">
            <Filtros filtros={filtros} verStock={verStock} onCambiar={cambiar} />
            {lista.total === 0 ? (
              <div role="status" className="grid justify-items-center gap-3 py-8 text-center">
                <p className="text-muted-foreground">
                  {filtros.buscar
                    ? `No encontramos productos para "${filtros.buscar}" con estos filtros.`
                    : 'No hay productos con estos filtros.'}
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  <Button variant="outline" onClick={() => cambiar(SIN_FILTROS)}>
                    Quitar filtros
                  </Button>
                  {filtros.estado !== 'todos' && (
                    <Button variant="ghost" onClick={() => cambiar({ estado: 'todos' })}>
                      {filtros.estado === 'activos'
                        ? 'Incluir los inactivos'
                        : 'Incluir los activos'}
                    </Button>
                  )}
                </div>
              </div>
            ) : (
              <>
                <table
                  aria-busy={productos.isPlaceholderData}
                  className={`w-full text-sm transition-opacity ${productos.isPlaceholderData ? 'opacity-60' : ''}`}
                >
                  <thead className="text-left align-bottom text-muted-foreground">
                    <tr>
                      <ColumnaOrdenable orden="nombre" filtros={filtros} onCambiar={cambiar}>
                        Producto
                      </ColumnaOrdenable>
                      <th className="hidden py-2 font-normal sm:table-cell">SKU</th>
                      <th className="hidden py-2 font-normal md:table-cell">Categoría</th>
                      <ColumnaOrdenable
                        orden="precio"
                        filtros={filtros}
                        onCambiar={cambiar}
                        className="pr-4 text-right"
                      >
                        Precio
                      </ColumnaOrdenable>
                      {verStock && (
                        <ColumnaOrdenable
                          orden="stock"
                          filtros={filtros}
                          onCambiar={cambiar}
                          className="text-right sm:pr-4"
                        >
                          {activa && !activa.sucursal && variasSucursales ? 'Stock total' : 'Stock'}
                        </ColumnaOrdenable>
                      )}
                      <th className="hidden py-2 font-normal sm:table-cell">Estado</th>
                      {puedeEditar && (
                        <th>
                          <span className="sr-only">Editar</span>
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {lista.productos.map((producto) => (
                      // Con otros filtros, las variantes vuelven a abrirse o cerrarse solas.
                      <Fila
                        key={`${producto.id} ${filtros.stock} ${filtros.buscar}`}
                        producto={producto}
                        verStock={verStock}
                        puedeEditar={puedeEditar}
                      />
                    ))}
                  </tbody>
                </table>
                <Paginas lista={lista} onIr={(pagina) => cambiar({ pagina })} />
              </>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
