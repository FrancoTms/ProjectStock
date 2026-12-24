import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Plus } from 'lucide-react'
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { nombreCompleto, opcionesDe, useCategorias } from '@/lib/categorias'
import { ESTILO_SELECT } from '@/lib/estilos'
import { mensajeDeError, usePermisos } from '@/lib/permisos'
import { useFormato } from '@/lib/preferencias'
import {
  aDireccion,
  type FiltrosProductos,
  formatearCantidad,
  leerFiltros,
  type ListaProductos,
  type ProductoListado,
  type UnidadMedida,
  useProductos,
} from '@/lib/productos'
import { useSucursalActiva } from '@/lib/sucursales'

const SIN_FILTROS = { buscar: '', categoria: '', estado: 'activos', stock: '', pagina: 1 } as const

type Cambiar = (cambio: Partial<FiltrosProductos>) => void

// Busca al dejar de escribir o con Enter, que es como termina un lector de códigos.
function Buscador({ buscar, onBuscar }: { buscar: string; onBuscar: (texto: string) => void }) {
  const [texto, setTexto] = useState(buscar)
  const enviado = useRef(buscar)
  const enviar = () => {
    const limpio = texto.trim()
    if (limpio === enviado.current) return
    enviado.current = limpio
    onBuscar(limpio)
  }
  const enviarUltimo = useEffectEvent(enviar)

  useEffect(() => {
    const espera = setTimeout(() => enviarUltimo(), 300)
    return () => clearTimeout(espera)
  }, [texto])
  // Cambió por fuera: "Quitar filtros" o el botón Atrás.
  useEffect(() => {
    if (buscar === enviado.current) return
    enviado.current = buscar
    setTexto(buscar)
  }, [buscar])

  return (
    <form
      role="search"
      className="grid min-w-56 flex-1 gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        enviar()
      }}
    >
      <Label htmlFor="buscar">Buscar</Label>
      <Input
        id="buscar"
        type="search"
        autoComplete="off"
        maxLength={100}
        placeholder="Nombre, SKU o código de barras"
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
      />
    </form>
  )
}

function Filtros({
  filtros,
  verStock,
  onCambiar,
}: {
  filtros: FiltrosProductos
  verStock: boolean
  onCambiar: Cambiar
}) {
  const { data: categorias } = useCategorias()
  const opciones = opcionesDe(categorias)
  const elegida = opciones.some(({ id }) => id === filtros.categoria)
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Buscador buscar={filtros.buscar} onBuscar={(buscar) => onCambiar({ buscar })} />
      {(opciones.length > 0 || filtros.categoria) && (
        <div className="grid gap-2">
          <Label htmlFor="categoria">Categoría</Label>
          <select
            id="categoria"
            className={`${ESTILO_SELECT} max-w-56`}
            value={filtros.categoria}
            onChange={(e) => onCambiar({ categoria: e.target.value })}
          >
            <option value="">Todas</option>
            {/* La dirección puede traer una que ya se eliminó. */}
            {filtros.categoria && !elegida && (
              <option value={filtros.categoria}>{categorias ? 'Ya no existe' : 'Cargando…'}</option>
            )}
            {opciones.map(({ id, texto }) => (
              <option key={id} value={id}>
                {texto}
              </option>
            ))}
          </select>
        </div>
      )}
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

function Fila({ producto, verStock }: { producto: ProductoListado; verStock: boolean }) {
  const formato = useFormato()
  const { precio, variantes, unidadMedida } = producto
  // null = no la tocó: se abre sola si la búsqueda encontró una variante.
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

function Paginas({
  lista: { pagina, paginas, total },
  onCambiar,
}: {
  lista: ListaProductos
  onCambiar: Cambiar
}) {
  const ir = (nueva: number) => {
    onCambiar({ pagina: nueva })
    window.scrollTo({ top: 0 })
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
      <p role="status" className="text-muted-foreground">
        {total} {total === 1 ? 'producto' : 'productos'}
        {paginas > 1 && ` · Página ${pagina} de ${paginas}`}
      </p>
      {paginas > 1 && (
        <nav aria-label="Páginas" className="flex gap-2">
          <Button variant="outline" disabled={pagina === 1} onClick={() => ir(pagina - 1)}>
            Anterior
          </Button>
          <Button variant="outline" disabled={pagina === paginas} onClick={() => ir(pagina + 1)}>
            Siguiente
          </Button>
        </nav>
      )}
    </div>
  )
}

// Listado y búsqueda de productos (HU-02-02). Faltan la marca (HU-02-07) y los
// niveles de stock bajo y crítico (HU-02-35).
export function ProductosPage() {
  const permisos = usePermisos()
  const verStock = permisos.puede('stock.ver')
  const puedeCrear = permisos.puede('productos.editar')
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
        {puedeCrear && lista?.hayProductos !== false && <BotonNuevo />}
      </div>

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
                {puedeCrear
                  ? 'Cargá el primero para empezar a controlar su stock.'
                  : 'Pedile a un administrador que cargue el primero.'}
              </p>
            </div>
            {puedeCrear && <BotonNuevo />}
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
                    </tr>
                  </thead>
                  <tbody>
                    {lista.productos.map((producto) => (
                      // Con otra búsqueda, las variantes vuelven a abrirse o cerrarse solas.
                      <Fila
                        key={`${producto.id} ${filtros.buscar}`}
                        producto={producto}
                        verStock={verStock}
                      />
                    ))}
                  </tbody>
                </table>
                <Paginas lista={lista} onCambiar={cambiar} />
              </>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
