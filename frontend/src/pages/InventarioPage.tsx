import {
  BellRing,
  Bookmark,
  BookmarkPlus,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Diff,
  MapPin,
  Pencil,
  Plus,
  ScanBarcode,
  Trash2,
  Truck,
} from 'lucide-react'
import { Fragment, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { AjusteStock } from '@/components/AjusteStock'
import { CeldasStock, Ubicacion } from '@/components/CeldasStock'
import { ConPermiso } from '@/components/ConPermiso'
import { LimitesStock, type ProductoElegido } from '@/components/LimitesStock'
import { Buscador, FiltroCategoria, OrdenarPor, Paginas, Vacio } from '@/components/Listado'
import { PorLlegar } from '@/components/PorLlegar'
import { ReservarStock } from '@/components/ReservarStock'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { UbicacionStock } from '@/components/UbicacionStock'
import { nombreCompleto } from '@/lib/categorias'
import { ESTILO_SELECT } from '@/lib/estilos'
import { mensajeDeError, usePermisos } from '@/lib/permisos'
import { formatearCantidad } from '@/lib/productos'
import { useDondeReservar, useReservas } from '@/lib/reservas'
import {
  aDireccionStock,
  CODIGOS_NIVEL,
  conVariante,
  type FiltrosStock,
  leerFiltrosStock,
  NIVELES,
  type ProductoEnStock,
  useAlertasStock,
  usePorLlegar,
  useStock,
} from '@/lib/stock'
import { useSucursalActiva } from '@/lib/sucursales'
import { useVencimientos } from '@/lib/vencimientos'

const SIN_FILTROS = { buscar: '', categoria: '', estado: '', pagina: 1 } as const

// Las de la tabla cuando se ven todas: el formulario ocupa el ancho completo.
const COLUMNAS = 9

type Sucursal = { id: string; nombre: string }
type Actuales = Pick<
  ProductoEnStock,
  'cantidad' | 'reservado' | 'disponible' | 'minimo' | 'maximo' | 'ubicacion'
>
// advertencia: se guardó, pero hay algo para revisar.
type Aviso = { texto: string; advertencia?: boolean }

// Para ajustar el stock de un producto en una sucursal, su mínimo y su máximo o dónde está.
type Edicion = {
  // La que se ve, si es una sola. null = se ven varias: cada una va en su fila.
  sucursalActiva: Sucursal | null
  // En las que puede operar. Vacío = no puede cambiar nada.
  operables: Sucursal[]
  // En las que puede reservar para un cliente (HU-02-42).
  reservables: Sucursal[]
  elegido: boolean
  onElegir: () => void
  onGuardado: (aviso: Aviso) => void
}

const simple = (texto: string) =>
  texto
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()

// Si alguna de las palabras que se buscaron está en la ubicación.
const mencionaUbicacion = (buscar: string, ubicacion: string | null) =>
  !!ubicacion &&
  simple(buscar)
    .split(/\s+/)
    .some((palabra) => palabra && simple(ubicacion).includes(palabra))

function Fila({
  producto,
  estado,
  buscar,
  edicion: { sucursalActiva, operables, reservables, elegido, onElegir, onGuardado },
}: {
  producto: ProductoEnStock
  estado: FiltrosStock['estado']
  buscar: string
  edicion: Edicion
}) {
  const { sucursales, unidadMedida } = producto
  // null = no la tocó: se abre sola si lo que se filtró está en una sucursal y no
  // en el total, o si se buscó por su ubicación.
  const [elegida, setElegida] = useState<boolean | null>(null)
  const abierta =
    elegida ??
    ((estado !== '' && producto.nivel !== estado) ||
      sucursales.some((s) => mencionaUbicacion(buscar, s.ubicacion)))
  const paraReponer = sucursales.filter((s) => s.nivel !== 'normal').length
  const Flecha = abierta ? ChevronDown : ChevronRight
  // El formulario abierto y en qué sucursal.
  const [editando, setEditando] = useState<{
    sucursalId: string
    que: 'ajuste' | 'limites' | 'ubicacion' | 'reserva'
  } | null>(null)
  const puedeEditar = operables.length > 0
  const conAcciones = puedeEditar || reservables.length > 0
  // Si se ve una sola sucursal, no hace falta aclarar cuál es.
  const conLugar = (sucursal: Sucursal) =>
    conVariante(producto) + (sucursalActiva ? '' : ` en ${sucursal.nombre}`)

  const celdaEditar = (sucursal: Sucursal | null, alto: string) =>
    conAcciones && (
      <td className={`${alto} text-right`}>
        {sucursal && (
          <div className="flex flex-col items-end gap-1 sm:flex-row sm:justify-end">
            {(
              [
                { que: 'ajuste', titulo: 'Ajustar stock', Icono: Diff, donde: operables },
                {
                  que: 'limites',
                  titulo: 'Definir mínimo y máximo',
                  Icono: Pencil,
                  donde: operables,
                },
                { que: 'ubicacion', titulo: 'Cambiar ubicación', Icono: MapPin, donde: operables },
                { que: 'reserva', titulo: 'Reservar', Icono: BookmarkPlus, donde: reservables },
              ] as const
            ).map(({ que, titulo, Icono, donde }) => {
              if (!donde.some((s) => s.id === sucursal.id)) return null
              const abierto = editando?.sucursalId === sucursal.id && editando.que === que
              return (
                <Button
                  key={que}
                  size="icon-xs"
                  variant="ghost"
                  title={titulo}
                  aria-label={`${titulo} de ${conVariante(producto)} en ${sucursal.nombre}`}
                  aria-expanded={abierto}
                  onClick={() => setEditando(abierto ? null : { sucursalId: sucursal.id, que })}
                >
                  <Icono aria-hidden />
                </Button>
              )
            })}
          </div>
        )}
      </td>
    )
  const filaFormulario = (sucursal: Sucursal | null, actuales: Actuales) =>
    sucursal &&
    editando?.sucursalId === sucursal.id && (
      <tr className="bg-muted/40">
        <td colSpan={COLUMNAS} className="p-3">
          {editando.que === 'ajuste' ? (
            <AjusteStock
              producto={producto}
              sucursal={sucursal}
              cantidad={actuales.cantidad}
              onGuardado={({ stock, enNegativo }) => {
                setEditando(null)
                onGuardado({
                  texto: `Ajustamos el stock de ${conLugar(sucursal)}: ahora hay ${formatearCantidad(stock, unidadMedida)}.${enNegativo ? ' Quedó en negativo: revisalo cuando puedas.' : ''}`,
                  advertencia: enNegativo,
                })
              }}
              onCancelar={() => setEditando(null)}
            />
          ) : editando.que === 'reserva' ? (
            <ReservarStock
              producto={producto}
              sucursal={sucursal}
              stock={actuales}
              onGuardado={(texto) => {
                setEditando(null)
                onGuardado({ texto })
              }}
              onCancelar={() => setEditando(null)}
            />
          ) : editando.que === 'ubicacion' ? (
            <UbicacionStock
              productoId={producto.id}
              sucursalId={sucursal.id}
              actual={actuales.ubicacion}
              onGuardado={() => {
                setEditando(null)
                onGuardado({ texto: `Guardamos la ubicación de ${conLugar(sucursal)}.` })
              }}
              onCancelar={() => setEditando(null)}
            />
          ) : (
            <LimitesStock
              productos={[producto]}
              sucursales={[sucursal]}
              actuales={actuales}
              onGuardado={() => {
                setEditando(null)
                onGuardado({
                  texto: `Guardamos el mínimo y el máximo de ${conLugar(sucursal)}.`,
                })
              }}
              onCancelar={() => setEditando(null)}
            />
          )}
        </td>
      </tr>
    )

  return (
    <>
      <tr className="border-t align-top">
        {puedeEditar && (
          <td className="py-3 pr-3">
            <input
              type="checkbox"
              className="mt-0.5 block"
              aria-label={`Elegir ${conVariante(producto)}`}
              checked={elegido}
              onChange={onElegir}
            />
          </td>
        )}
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
          <Ubicacion ubicacion={producto.ubicacion} />
          <PorLlegar porLlegar={producto.porLlegar} unidad={unidadMedida} />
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
        <CeldasStock
          stock={producto}
          unidad={unidadMedida}
          alto="py-3"
          conReponer={!sucursales.length}
        />
        {celdaEditar(sucursalActiva, 'py-3')}
      </tr>
      {filaFormulario(sucursalActiva, producto)}
      {abierta &&
        sucursales.map((sucursal) => (
          <Fragment key={sucursal.id}>
            <tr className="bg-muted/40 align-top">
              {puedeEditar && <td />}
              <td className="py-2 pr-4 pl-5 wrap-anywhere">
                {sucursal.nombre}
                <Ubicacion ubicacion={sucursal.ubicacion} />
                <PorLlegar porLlegar={sucursal.porLlegar} unidad={unidadMedida} />
              </td>
              <td className="hidden md:table-cell" />
              <td className="hidden lg:table-cell" />
              <CeldasStock stock={sucursal} unidad={unidadMedida} alto="py-2" />
              {celdaEditar(sucursal, 'py-2')}
            </tr>
            {filaFormulario(sucursal, sucursal)}
          </Fragment>
        ))}
    </>
  )
}

// Lleva a las alertas de stock mínimo, con cuántas hay activas (HU-02-36).
function BotonAlertas() {
  const { data } = useAlertasStock({ buscar: '', categoria: '', pagina: 1 })
  return (
    <Button variant="outline" asChild>
      <Link to="/stock/alertas">
        <BellRing aria-hidden /> Alertas
        {!!data?.total && (
          <span className="rounded-full bg-orange-100 px-1.5 text-xs text-orange-900 tabular-nums">
            {data.total}
            <span className="sr-only"> activas</span>
          </span>
        )}
      </Link>
    </Button>
  )
}

// Lleva a los lotes vencidos y por vencer, con cuántos hay (HU-02-40). Sin lotes en el plan
// aparece solo si quedó alguno.
function BotonVencimientos() {
  const { data } = useVencimientos({ buscar: '', categoria: '', estado: '', pagina: 1 })
  const { data: mios } = usePermisos()
  if (!data?.total && !mios?.plan?.funciones.includes('CONTROL_INVENTARIO')) return null
  return (
    <Button variant="outline" asChild>
      <Link to="/stock/vencimientos">
        <CalendarClock aria-hidden /> Vencimientos
        {!!data?.total && (
          <span
            className={`rounded-full px-1.5 text-xs tabular-nums ${data.vencidos.lotes ? 'bg-red-50 text-red-800' : 'bg-amber-50 text-amber-900'}`}
          >
            {data.total}
            {data.vencidos.lotes > 0 && (
              <span className="sr-only">, {data.vencidos.lotes} ya vencidos</span>
            )}
          </span>
        )}
      </Link>
    </Button>
  )
}

// Lleva a lo que está en camino, con cuántas entregas hay (HU-02-41). Sin transferencias en
// el plan aparece solo si quedó algo por recibir.
function BotonPorLlegar() {
  const { data } = usePorLlegar({ buscar: '', categoria: '', pagina: 1 })
  const { data: mios } = usePermisos()
  if (!data?.total && !mios?.plan?.funciones.includes('TRANSFERENCIAS')) return null
  return (
    <Button variant="outline" asChild>
      <Link to="/stock/por-llegar">
        <Truck aria-hidden /> Por llegar
        {!!data?.total && (
          <span
            className={`rounded-full px-1.5 text-xs tabular-nums ${data.atrasadas ? 'bg-red-50 text-red-800' : 'bg-muted'}`}
          >
            {data.total}
            {data.atrasadas > 0 && <span className="sr-only">, {data.atrasadas} con atraso</span>}
          </span>
        )}
      </Link>
    </Button>
  )
}

// Lleva a lo que está apartado para clientes, con cuántas reservas hay (HU-02-42). Sin
// reservas en el plan aparece solo si quedó alguna.
function BotonReservas() {
  const { data } = useReservas({ buscar: '', categoria: '', estado: 'VIGENTE', pagina: 1 })
  const { data: mios } = usePermisos()
  if (!data?.total && !mios?.plan?.funciones.includes('REPOSICION')) return null
  return (
    <Button variant="outline" asChild>
      <Link to="/stock/reservas">
        <Bookmark aria-hidden /> Reservas
        {!!data?.total && (
          <span className="rounded-full bg-muted px-1.5 text-xs tabular-nums">
            {data.total}
            <span className="sr-only"> vigentes</span>
          </span>
        )}
      </Link>
    </Button>
  )
}

// Consulta de stock por sucursal (HU-02-23), con su mínimo y su máximo (HU-02-35), los
// ajustes (HU-02-25), la ubicación en el depósito (HU-02-43) y las reservas (HU-02-42).
export function InventarioPage() {
  const [params, setParams] = useSearchParams()
  const filtros = leerFiltrosStock(params)
  const stock = useStock(filtros)
  const { data: activa } = useSucursalActiva()
  const { puede, data: mios } = usePermisos()
  const operables = puede('stock.ajustar')
    ? (activa?.disponibles.filter((s) => !s.soloConsulta) ?? [])
    : []
  const reservables = useDondeReservar()
  // Se mantienen al cambiar de página o de filtro, para juntar de varias búsquedas.
  const [elegidos, setElegidos] = useState<ProductoElegido[]>([])
  const [aplicando, setAplicando] = useState(false)
  const [aviso, setAviso] = useState<Aviso | null>(null)
  const elegir = (productos: ProductoElegido[], si: boolean) => {
    setAviso(null)
    const ids = new Set(productos.map((p) => p.id))
    const demas = elegidos.filter((p) => !ids.has(p.id))
    setElegidos(si ? [...demas, ...productos] : demas)
    if (!si && !demas.length) setAplicando(false)
  }
  const estaElegido = ({ id }: ProductoElegido) => elegidos.some((p) => p.id === id)
  const cambiar = (cambio: Partial<FiltrosStock>) =>
    // Con otro filtro se empieza de nuevo por la primera página.
    setParams(aDireccionStock({ ...filtros, pagina: 1, ...cambio }), { replace: true })
  const inventario = stock.data
  const sinSucursal = activa?.disponibles.length === 0
  const variasSucursales = (activa?.disponibles.length ?? 0) > 1
  const todosElegidos = !!inventario?.productos.length && inventario.productos.every(estaElegido)
  const verTodas = variasSucursales && !activa?.sucursal

  return (
    <div className="mx-auto grid max-w-5xl gap-6 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-medium">Inventario</h1>
          {/* Con una sola sucursal no hace falta aclarar cuál es. */}
          {variasSucursales && (
            <p className="mt-1 text-sm text-muted-foreground">
              {activa?.sucursal
                ? `Stock de ${activa.sucursal.nombre}`
                : 'Total de todas las sucursales'}
            </p>
          )}
        </div>
        {inventario?.hayProductos && !sinSucursal && (
          <div className="flex flex-wrap gap-2">
            <BotonAlertas />
            <BotonVencimientos />
            <BotonPorLlegar />
            <BotonReservas />
            {operables.length > 0 && (
              <>
                <Button variant="outline" asChild>
                  <Link to="/stock/ajuste">
                    <ScanBarcode aria-hidden /> Ajustar varios
                  </Link>
                </Button>
                {mios?.plan?.funciones.includes('CONTROL_INVENTARIO') && (
                  <Button variant="outline" asChild>
                    <Link to="/stock/mermas/nueva">
                      <Trash2 aria-hidden /> Registrar merma
                    </Link>
                  </Button>
                )}
                <Button variant="outline" asChild>
                  <Link to="/stock/inicial">
                    <ClipboardList aria-hidden /> Cargar stock inicial
                  </Link>
                </Button>
              </>
            )}
          </div>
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
              <Buscador
                buscar={filtros.buscar}
                onBuscar={(buscar) => cambiar({ buscar })}
                conUbicacion
              />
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
              {/* Con varias, cada sucursal tiene la suya. */}
              {!verTodas && (
                <OrdenarPor orden={filtros.orden} onElegir={(orden) => cambiar({ orden })} />
              )}
            </div>
            {aviso && (
              <p
                role="status"
                className={`text-sm ${aviso.advertencia ? 'rounded-lg bg-amber-50 p-3 text-amber-900' : 'text-muted-foreground'}`}
              >
                {aviso.texto}
              </p>
            )}
            {elegidos.length > 0 && operables.length > 0 && (
              <div className="grid gap-3 rounded-lg bg-muted p-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
                  <p className="font-medium">
                    {elegidos.length === 1
                      ? '1 producto elegido'
                      : `${elegidos.length} productos elegidos`}
                  </p>
                  {!aplicando && (
                    <Button size="sm" onClick={() => setAplicando(true)}>
                      Definir mínimo y máximo
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => elegir(elegidos, false)}>
                    Quitar selección
                  </Button>
                </div>
                {aplicando && (
                  <LimitesStock
                    // Con otra sucursal elegida arriba, empieza de nuevo por esa.
                    key={activa?.sucursal?.id ?? 'todas'}
                    productos={elegidos}
                    sucursales={operables}
                    elegidasAlAbrir={operables
                      .filter((s) => !activa?.sucursal || s.id === activa.sucursal.id)
                      .map((s) => s.id)}
                    onGuardado={() => {
                      elegir(elegidos, false)
                      setAviso({
                        texto:
                          elegidos.length === 1
                            ? `Guardamos los cambios de ${conVariante(elegidos[0])}.`
                            : `Guardamos los cambios de ${elegidos.length} productos.`,
                      })
                    }}
                    onCancelar={() => setAplicando(false)}
                  />
                )}
              </div>
            )}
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
                      {operables.length > 0 && (
                        <th className="w-7 py-2 pr-3">
                          <input
                            type="checkbox"
                            className="mb-0.5 block"
                            aria-label="Elegir todos los de esta página"
                            checked={todosElegidos}
                            onChange={() => elegir(inventario.productos, !todosElegidos)}
                          />
                        </th>
                      )}
                      <th className="py-2 font-normal">Producto</th>
                      <th className="hidden py-2 font-normal md:table-cell">SKU</th>
                      <th className="hidden py-2 font-normal lg:table-cell">Categoría</th>
                      <th className="py-2 pr-4 text-right font-normal">
                        {verTodas ? 'Stock total' : 'Stock'}
                      </th>
                      <th className="hidden py-2 pr-4 text-right font-normal sm:table-cell">
                        Mínimo
                      </th>
                      <th className="hidden py-2 pr-4 text-right font-normal sm:table-cell">
                        Máximo
                      </th>
                      <th className="py-2 font-normal">Estado</th>
                      {(operables.length > 0 || reservables.length > 0) && (
                        <th>
                          <span className="sr-only">Acciones</span>
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {inventario.productos.map((producto) => (
                      // Con otro estado, las sucursales vuelven a abrirse o cerrarse solas.
                      <Fila
                        key={`${producto.id} ${filtros.estado}`}
                        producto={producto}
                        estado={filtros.estado}
                        buscar={filtros.buscar}
                        edicion={{
                          sucursalActiva: activa?.sucursal ?? null,
                          operables,
                          reservables,
                          elegido: estaElegido(producto),
                          onElegir: () => elegir([producto], !estaElegido(producto)),
                          onGuardado: setAviso,
                        }}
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
