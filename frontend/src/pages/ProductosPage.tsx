import { useMutation } from '@tanstack/react-query'
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Lock,
  Pencil,
  Percent,
  Plus,
  Tag,
  Upload,
} from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import { type ReactNode, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { AvisoError } from '@/components/AvisosFormulario'
import { BajaProducto } from '@/components/BajaProducto'
import { Reservado, Ubicacion } from '@/components/CeldasStock'
import { ImagenProducto } from '@/components/ImagenProducto'
import { Buscador, FiltroCategoria, FiltroMarca, Paginas } from '@/components/Listado'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { nombreCompleto } from '@/lib/categorias'
import {
  buscarPorCodigo,
  codigoSinProducto,
  puedeSerCodigo,
  rutaCrearConCodigo,
} from '@/lib/escaneo'
import { ESTILO_SELECT } from '@/lib/estilos'
import { mensajeDeError, usePermisos } from '@/lib/permisos'
import { useFormato } from '@/lib/preferencias'
import {
  aDireccion,
  type CambioEstado,
  type EstadoCambiado,
  type EstadoListado,
  type FiltrosProductos,
  type FormatoExportacion,
  formatearCantidad,
  loQueQueda,
  leerFiltros,
  type ProductoListado,
  type UnidadMedida,
  useCambiarEstado,
  useExportarProductos,
  useProductos,
} from '@/lib/productos'
import { useSucursalActiva } from '@/lib/sucursales'
import { Aviso } from '@/pages/PerfilPage'

const SIN_FILTROS = {
  buscar: '',
  categoria: '',
  marca: '',
  estado: 'activos',
  stock: '',
  pagina: 1,
} as const

type Cambiar = (cambio: Partial<FiltrosProductos>) => void

function Filtros({
  filtros,
  verStock,
  onCambiar,
  onEnter,
}: {
  filtros: FiltrosProductos
  verStock: boolean
  onCambiar: Cambiar
  onEnter: (texto: string) => void
}) {
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Buscador
        buscar={filtros.buscar}
        onBuscar={(buscar) => onCambiar({ buscar })}
        onEnter={onEnter}
        // Para escanear apenas se entra. En un celular abriría el teclado.
        autoFocus={window.matchMedia('(pointer: fine)').matches}
        conUbicacion={verStock}
      />
      <FiltroCategoria
        categoria={filtros.categoria}
        onElegir={(categoria) => onCambiar({ categoria })}
      />
      <FiltroMarca marca={filtros.marca} onElegir={(marca) => onCambiar({ marca })} />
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
  otro,
}: {
  orden: FiltrosProductos['orden']
  filtros: FiltrosProductos
  onCambiar: Cambiar
  className?: string
  children: ReactNode
  // Otro orden que va en la misma columna.
  otro?: { orden: FiltrosProductos['orden']; titulo: string }
}) {
  return (
    <th
      className={`py-2 font-normal ${className}`}
      aria-sort={
        filtros.orden === orden || filtros.orden === otro?.orden
          ? filtros.direccion === 'desc'
            ? 'descending'
            : 'ascending'
          : undefined
      }
    >
      <BotonOrden orden={orden} filtros={filtros} onCambiar={onCambiar}>
        {children}
      </BotonOrden>
      {otro && (
        <span className="block whitespace-nowrap sm:ml-1 sm:inline">
          <span className="hidden sm:inline" aria-hidden>
            ·{' '}
          </span>
          <BotonOrden orden={otro.orden} filtros={filtros} onCambiar={onCambiar}>
            {otro.titulo}
          </BotonOrden>
        </span>
      )}
    </th>
  )
}

function BotonOrden({
  orden,
  filtros,
  onCambiar,
  children,
}: {
  orden: FiltrosProductos['orden']
  filtros: FiltrosProductos
  onCambiar: Cambiar
  children: ReactNode
}) {
  const elegida = filtros.orden === orden
  const descendente = filtros.direccion === 'desc'
  const Flecha = descendente ? ArrowDown : ArrowUp
  return (
    <button
      type="button"
      className={`inline-flex items-center gap-1 rounded-sm outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 ${elegida ? 'text-foreground' : ''}`}
      onClick={() => onCambiar({ orden, direccion: elegida && !descendente ? 'desc' : 'asc' })}
    >
      {children}
      {elegida && <Flecha className="size-3.5 shrink-0" aria-hidden />}
    </button>
  )
}

function Cantidad({
  stock,
  reservado,
  unidad,
}: {
  stock: string | null
  reservado: string | null
  unidad: UnidadMedida
}) {
  if (stock === null) return '—'
  return (
    <>
      <span className={Number(stock) <= 0 ? 'font-medium text-destructive' : undefined}>
        {Number(stock) === 0 ? 'Sin stock' : formatearCantidad(stock, unidad)}
      </span>
      {reservado !== null && (
        <Reservado
          reservado={reservado}
          disponible={String(loQueQueda(stock, reservado))}
          unidad={unidad}
        />
      )}
    </>
  )
}

const Estado = ({ activo }: { activo: boolean }) =>
  activo ? 'Activo' : <span className="text-muted-foreground">Inactivo</span>

function Fila({
  producto,
  verStock,
  puedeEditar,
  cambio,
  confirmando,
  onConfirmar,
}: {
  producto: ProductoListado
  verStock: boolean
  puedeEditar: boolean
  // null = no puede desactivar ni reactivar.
  cambio: CambioEstado | null
  // Se está por desactivar este producto.
  confirmando: boolean
  onConfirmar: (abrir: boolean) => void
}) {
  const formato = useFormato()
  const { search } = useLocation()
  const { precio, variantes, unidadMedida } = producto
  // null = no la tocó: se abre sola si los filtros encontraron una variante.
  const [elegida, setElegida] = useState<boolean | null>(null)
  const abierta = elegida ?? variantes.some((v) => v.encontrada)
  const Flecha = abierta ? ChevronDown : ChevronRight
  const [primera, ...otras] = new Set(variantes.flatMap((v) => v.ubicacion ?? []))
  const ubicacion =
    producto.ubicacion ?? (otras.length ? `${otras.length + 1} ubicaciones` : (primera ?? null))

  return (
    <>
      <tr className="border-t align-top">
        <td className="py-3 pr-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:gap-3">
            <ImagenProducto
              producto={producto}
              tamano="miniatura"
              className="size-10 sm:size-12"
            />
            <div className="min-w-0">
              <Link
                to={`/productos/${producto.id}`}
                state={{ listado: search }}
                className="rounded-sm font-medium wrap-anywhere outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                {producto.nombre}
              </Link>
              <span className="block text-xs wrap-anywhere text-muted-foreground sm:hidden">
                {producto.sku}
                {!producto.activo && ' · Inactivo'}
              </span>
              {producto.categoria && (
                <span className="block text-xs wrap-anywhere text-muted-foreground md:hidden">
                  {nombreCompleto(producto.categoria)}
                </span>
              )}
              {producto.marca && (
                <span className="block text-xs wrap-anywhere text-muted-foreground">
                  {producto.marca.nombre}
                </span>
              )}
              {/* Con variantes, la de cada una. Más de una no entra: están al abrirlas. */}
              <Ubicacion ubicacion={ubicacion} />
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
            </div>
          </div>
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
            <Cantidad
              stock={producto.stock}
              reservado={producto.reservado}
              unidad={unidadMedida}
            />
          </td>
        )}
        <td className="hidden py-3 sm:table-cell">
          <Estado activo={producto.activo} />
        </td>
        {(puedeEditar || cambio) && (
          <td className="py-3 pl-2 text-right">
            <div className="flex flex-wrap justify-end gap-1">
              {puedeEditar && (
                <>
                  <Button size="icon-xs" variant="ghost" title="Editar" asChild>
                    <Link
                      to={`/productos/${producto.id}/editar`}
                      state={{ listado: search }}
                      aria-label={`Editar ${producto.nombre}`}
                    >
                      <Pencil aria-hidden />
                    </Link>
                  </Button>
                  <Button size="icon-xs" variant="ghost" title="Duplicar" asChild>
                    <Link
                      to={`/productos/nuevo?duplicar=${producto.id}`}
                      state={{ listado: search }}
                      aria-label={`Duplicar ${producto.nombre}`}
                    >
                      <Copy aria-hidden />
                    </Link>
                  </Button>
                </>
              )}
              {cambio && (
                <Button
                  size="icon-xs"
                  variant="ghost"
                  title={producto.activo ? 'Desactivar' : 'Reactivar'}
                  aria-label={`${producto.activo ? 'Desactivar' : 'Reactivar'} ${producto.nombre}`}
                  aria-expanded={producto.activo ? confirmando : undefined}
                  disabled={cambio.isPending}
                  onClick={() =>
                    producto.activo
                      ? onConfirmar(!confirmando)
                      : cambio.mutate({ id: producto.id, activo: true })
                  }
                >
                  {producto.activo ? <Archive aria-hidden /> : <ArchiveRestore aria-hidden />}
                </Button>
              )}
            </div>
          </td>
        )}
      </tr>
      {cambio && confirmando && producto.activo && (
        <tr>
          {/* Más que las columnas que haya: ocupa todo el ancho. */}
          <td colSpan={7} className="pb-3">
            <BajaProducto
              producto={producto}
              cambio={cambio}
              onCancelar={() => onConfirmar(false)}
            />
          </td>
        </tr>
      )}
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
              <Ubicacion ubicacion={variante.ubicacion} />
            </td>
            <td className="hidden py-2 pr-4 wrap-anywhere sm:table-cell">{variante.sku}</td>
            <td className="hidden md:table-cell" />
            <td className="py-2 pr-4 text-right tabular-nums">
              {formato.importe(variante.precioVenta)}
            </td>
            {verStock && (
              <td className="py-2 text-right tabular-nums sm:pr-4">
                <Cantidad
                  stock={variante.stock}
                  reservado={variante.reservado}
                  unidad={unidadMedida}
                />
              </td>
            )}
            <td className="hidden py-2 sm:table-cell">
              <Estado activo={variante.activo} />
            </td>
            {(puedeEditar || cambio) && <td />}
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

// HU-02-15.
function BotonImportar() {
  return (
    <Button variant="outline" asChild>
      <Link to="/productos/importar">
        <Upload aria-hidden /> Importar
      </Link>
    </Button>
  )
}

const OPCION =
  'flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none select-none data-highlighted:bg-muted'

// HU-02-16.
function BotonExportar({
  exportando,
  disabled,
  onExportar,
}: {
  exportando: boolean
  disabled: boolean
  onExportar: (formato: FormatoExportacion) => void
}) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button variant="outline" disabled={disabled}>
          <Download aria-hidden /> {exportando ? 'Exportando…' : 'Exportar'}
          <ChevronDown aria-hidden />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="start"
          sideOffset={6}
          collisionPadding={8}
          className="z-50 grid min-w-44 gap-1 rounded-lg border bg-popover p-1 text-popover-foreground shadow-md"
        >
          <DropdownMenu.Item className={OPCION} onSelect={() => onExportar('xlsx')}>
            <FileSpreadsheet className="size-4" aria-hidden /> Excel (.xlsx)
          </DropdownMenu.Item>
          <DropdownMenu.Item className={OPCION} onSelect={() => onExportar('csv')}>
            <FileText className="size-4" aria-hidden /> CSV (.csv)
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}

// HU-02-12. Lleva la categoría y la marca que se están viendo. Si el plan no lo incluye,
// lo ve con candado quien puede cambiar de plan.
function BotonPrecios({ categoria, marca }: Pick<FiltrosProductos, 'categoria' | 'marca'>) {
  const { data: mios, puede } = usePermisos()
  const incluido = mios?.plan?.funciones.includes('PRODUCTOS_AVANZADOS')
  if (!puede('precios.editar') && !puede('costos.ver')) return null
  if (!incluido && !mios?.rol?.esAdministrador) return null
  const params = new URLSearchParams({
    ...(categoria && { categoria }),
    ...(marca && { marca }),
  })
  return (
    <Button variant="outline" asChild>
      <Link to={{ pathname: '/productos/actualizar-precios', search: params.toString() }}>
        {incluido ? <Percent aria-hidden /> : <Lock aria-hidden />} Actualizar precios
      </Link>
    </Button>
  )
}

// HU-02-22. Si el plan no lo incluye, igual que los precios.
function BotonEtiquetas() {
  const { data: mios } = usePermisos()
  const incluido = mios?.plan?.funciones.includes('PRODUCTOS_AVANZADOS')
  if (!incluido && !mios?.rol?.esAdministrador) return null
  return (
    <Button variant="outline" asChild>
      <Link to="/productos/etiquetas">
        {incluido ? <Tag aria-hidden /> : <Lock aria-hidden />} Etiquetas
      </Link>
    </Button>
  )
}

// Listado y búsqueda de productos (HU-02-02).
export function ProductosPage() {
  const permisos = usePermisos()
  const verStock = permisos.puede('stock.ver')
  const puedeEditar = permisos.puede('productos.editar')
  const puedeDesactivar = permisos.puede('productos.desactivar')
  const { guardado } = (useLocation().state as EstadoListado) ?? {}
  const [porDesactivar, setPorDesactivar] = useState<string | null>(null)
  const [cambiado, setCambiado] = useState<EstadoCambiado | null>(null)
  const cambio = useCambiarEstado((producto) => {
    setPorDesactivar(null)
    setCambiado(producto)
  })
  const [params, setParams] = useSearchParams()
  const filtros = leerFiltros(params, verStock)
  const productos = useProductos(filtros, permisos.isSuccess)
  const { data: activa } = useSucursalActiva(verStock)
  const exportar = useExportarProductos()
  const cambiar: Cambiar = (nuevos) => {
    exportar.reset()
    setPorDesactivar(null)
    setCambiado(null)
    setSinProducto(null)
    cambio.reset()
    // Con otro filtro u otro orden se empieza de nuevo por la primera página.
    setParams(aDireccion({ ...filtros, pagina: 1, ...nuevos }), { replace: true })
  }
  const lista = productos.data

  // Al escanear se abre el producto que tiene exactamente ese código (HU-02-20). Si no
  // hay ninguno, se busca como cualquier otro texto.
  const navigate = useNavigate()
  const { search } = useLocation()
  const [sinProducto, setSinProducto] = useState<string | null>(null)
  const escaneo = useMutation({ mutationFn: buscarPorCodigo })
  const escanear = (texto: string) =>
    escaneo.mutate(texto, {
      onSuccess: ({ id }) => navigate(`/productos/${id}`, { state: { listado: search } }),
      onError: (error) => {
        cambiar({ buscar: texto })
        if (codigoSinProducto(error) && puedeSerCodigo(texto)) setSinProducto(texto)
      },
    })
  // Un número largo es un código; otra palabra puede ser parte de un nombre, así que
  // solo se avisa si tampoco se encontró nada con ella.
  const avisarCodigo =
    sinProducto !== null &&
    (/^\d{4,}$/.test(sinProducto) || (lista?.total === 0 && !productos.isPlaceholderData))
  const verTodas = !!activa && !activa.sucursal && activa.disponibles.length > 1

  return (
    <div className="mx-auto grid max-w-5xl gap-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-medium">Productos</h1>
        {lista?.hayProductos !== false && (
          <div className="flex flex-wrap gap-2">
            <BotonEtiquetas />
            {puedeEditar && (
              <>
                <BotonPrecios categoria={filtros.categoria} marca={filtros.marca} />
                <BotonImportar />
              </>
            )}
            <BotonExportar
              exportando={exportar.isPending}
              disabled={exportar.isPending || productos.isPlaceholderData || !lista?.total}
              onExportar={(formato) => exportar.mutate({ formato, filtros })}
            />
            {puedeEditar && <BotonNuevo />}
          </div>
        )}
      </div>

      {guardado && !cambiado && !cambio.isError && (
        <Aviso>{`Guardamos los cambios de ${guardado}.`}</Aviso>
      )}
      {cambiado && !cambio.isError && (
        <Aviso>
          {cambiado.activo
            ? `Reactivamos ${cambiado.nombre}. Ya vuelve a aparecer en el inventario.`
            : `Desactivamos ${cambiado.nombre}. Lo encontrás eligiendo Inactivos en el filtro Estado.`}
        </Aviso>
      )}
      {cambio.isError && (
        <AvisoError
          error={cambio.error}
          generico="No pudimos cambiar el estado. Probá de nuevo en unos minutos."
        />
      )}
      {exportar.isError && (
        <AvisoError
          error={exportar.error}
          generico="No pudimos exportar los productos. Probá de nuevo en unos minutos."
        />
      )}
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
                  ? 'Cargá el primero o importá tu lista desde Excel para empezar a controlar su stock.'
                  : 'Pedile a un administrador que cargue el primero.'}
              </p>
            </div>
            {puedeEditar && (
              <div className="flex flex-wrap justify-center gap-2">
                <BotonNuevo />
                <BotonImportar />
              </div>
            )}
          </CardContent>
        </Card>
      )}
      {lista?.hayProductos && (
        <Card>
          <CardContent className="grid gap-4">
            <Filtros
              filtros={filtros}
              verStock={verStock}
              onCambiar={cambiar}
              onEnter={escanear}
            />
            {avisarCodigo && (
              <div
                role="status"
                className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900"
              >
                <p className="min-w-48 flex-1 wrap-anywhere">
                  Ningún producto tiene el código {sinProducto}.
                </p>
                {puedeEditar && (
                  <Button size="sm" asChild>
                    <Link to={rutaCrearConCodigo(sinProducto)} state={{ listado: search }}>
                      <Plus aria-hidden /> Crear producto con este código
                    </Link>
                  </Button>
                )}
              </div>
            )}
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
                      <ColumnaOrdenable
                        orden="nombre"
                        filtros={filtros}
                        onCambiar={cambiar}
                        // Con todas, cada sucursal tiene la suya (HU-02-43).
                        otro={
                          verStock && !verTodas
                            ? { orden: 'ubicacion', titulo: 'Ubicación' }
                            : undefined
                        }
                      >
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
                          {verTodas ? 'Stock total' : 'Stock'}
                        </ColumnaOrdenable>
                      )}
                      <th className="hidden py-2 font-normal sm:table-cell">Estado</th>
                      {(puedeEditar || puedeDesactivar) && (
                        <th>
                          <span className="sr-only">Acciones</span>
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
                        cambio={puedeDesactivar ? cambio : null}
                        confirmando={porDesactivar === producto.id}
                        onConfirmar={(abrir) => {
                          cambio.reset()
                          setPorDesactivar(abrir ? producto.id : null)
                        }}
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
