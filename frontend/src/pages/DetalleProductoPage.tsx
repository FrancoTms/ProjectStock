import { isAxiosError } from 'axios'
import {
  ArrowLeft,
  BookmarkPlus,
  Copy,
  Diff,
  History,
  Lock,
  MapPin,
  Pencil,
  Tag,
} from 'lucide-react'
import { Fragment, type ReactNode, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { AjusteStock } from '@/components/AjusteStock'
import { CeldasStock, Reservado, Ubicacion } from '@/components/CeldasStock'
import { IdentificarLotes } from '@/components/IdentificarLotes'
import { ImagenProducto } from '@/components/ImagenProducto'
import { LlegadaEstimada } from '@/components/PorLlegar'
import { Presentaciones } from '@/components/Presentaciones'
import { QueMovimiento } from '@/components/QueMovimiento'
import { ReservarStock } from '@/components/ReservarStock'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { UbicacionStock } from '@/components/UbicacionStock'
import { nombreCompleto } from '@/lib/categorias'
import {
  type Movimiento,
  type ProductoDetallado,
  type StockDetallado,
  useDetalleProducto,
  useMovimientos,
} from '@/lib/detalle-producto'
import type { Lote } from '@/lib/lotes'
import { mensajeDeError, usePermisos } from '@/lib/permisos'
import { porcentaje } from '@/lib/precios'
import { useFormato } from '@/lib/preferencias'
import {
  type EstadoListado,
  formatearCantidad,
  type UnidadMedida,
  UNIDADES,
  useRutaListado,
} from '@/lib/productos'
import { useDondeReservar } from '@/lib/reservas'
import { conVariante } from '@/lib/stock'
import { useSucursalActiva } from '@/lib/sucursales'
import { Aviso } from '@/pages/PerfilPage'

// Los que se ven sin abrir el historial completo.
const ULTIMOS = 5

// Más que las columnas que haya: ocupa todo el ancho.
const TODO_EL_ANCHO = 9

function Margen({ margen }: { margen: string | null | undefined }) {
  if (margen == null) return '—'
  return (
    <span className={Number(margen) < 0 ? 'text-destructive' : undefined}>
      {porcentaje(margen)}
    </span>
  )
}

function Dato({ nombre, children }: { nombre: string; children: ReactNode }) {
  return (
    <div className="grid content-start gap-0.5">
      <dt className="text-muted-foreground">{nombre}</dt>
      <dd className="wrap-anywhere">{children}</dd>
    </div>
  )
}

function Datos({ producto }: { producto: ProductoDetallado }) {
  const { categoria, codigosBarras, conVariantes, descripcion, marca, sku, unidadMedida } =
    producto
  const { controlaVencimiento } = producto
  return (
    <Card>
      <CardHeader>
        <CardTitle>Datos</CardTitle>
      </CardHeader>
      <CardContent>
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          <Dato nombre="SKU">{sku}</Dato>
          {!conVariantes && (
            <Dato nombre="Códigos de barras">{codigosBarras.join(', ') || '—'}</Dato>
          )}
          <Dato nombre="Categoría">{categoria ? nombreCompleto(categoria) : '—'}</Dato>
          <Dato nombre="Marca">{marca?.nombre ?? '—'}</Dato>
          <Dato nombre="Unidad de medida">{UNIDADES[unidadMedida].nombre}</Dato>
          {controlaVencimiento && (
            <Dato nombre="Lotes y vencimiento">Los controla: sale primero lo que vence antes</Dato>
          )}
          <div className="sm:col-span-2">
            <Dato nombre="Descripción">
              <span className="whitespace-pre-line">{descripcion ?? '—'}</span>
            </Dato>
          </div>
        </dl>
      </CardContent>
    </Card>
  )
}

// HU-02-13. Si el plan no lo incluye, lo ve con candado quien puede cambiar de plan.
function VerHistorialPrecios({ id }: { id: string }) {
  const { data: mios } = usePermisos()
  const { state } = useLocation()
  const incluido = mios?.plan?.funciones.includes('PRODUCTOS_AVANZADOS')
  if (!incluido && !mios?.rol?.esAdministrador) return null
  return (
    <Button variant="outline" size="sm" className="justify-self-start" asChild>
      <Link to={`/productos/${id}/precios`} state={state}>
        {incluido ? <History aria-hidden /> : <Lock aria-hidden />} Ver historial de precios
      </Link>
    </Button>
  )
}

function Precios({ producto }: { producto: ProductoDetallado }) {
  const formato = useFormato()
  const { alicuotaIva, margen, precioCosto, precioVenta, unidadMedida, variantes } = producto
  // Sin permiso, el costo no viene.
  const verCostos = precioCosto !== undefined
  return (
    <Card>
      <CardHeader>
        <CardTitle>Precios</CardTitle>
        <CardDescription>
          Por {UNIDADES[unidadMedida].por}. Son los mismos en todas las sucursales.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 text-sm">
        <dl className="grid gap-4 sm:grid-cols-2">
          <Dato nombre="Precio de venta">
            <span className="text-lg font-medium">{formato.importe(precioVenta)}</span>
            <span className="block text-xs text-muted-foreground">
              IVA incluido{alicuotaIva !== null && ` (${porcentaje(alicuotaIva)})`}
            </span>
          </Dato>
          {verCostos && (
            <>
              <Dato nombre="Costo">
                {precioCosto === null ? (
                  'Sin cargar'
                ) : (
                  <>
                    {formato.importe(precioCosto)}
                    <span className="block text-xs text-muted-foreground">IVA incluido</span>
                  </>
                )}
              </Dato>
              {!variantes.length && (
                <Dato nombre="Margen sobre el costo">
                  <Margen margen={margen} />
                </Dato>
              )}
            </>
          )}
        </dl>
        {verCostos && <VerHistorialPrecios id={producto.id} />}
      </CardContent>
    </Card>
  )
}

function Variantes({ variantes }: { variantes: ProductoDetallado['variantes'] }) {
  const formato = useFormato()
  const verMargen = variantes.some((v) => v.margen !== undefined)
  return (
    <Card>
      <CardHeader>
        <CardTitle>Variantes</CardTitle>
      </CardHeader>
      <CardContent>
        <table className="w-full text-sm">
          <thead className="text-left align-bottom text-muted-foreground">
            <tr>
              <th className="py-2 font-normal">Variante</th>
              <th className="hidden py-2 font-normal sm:table-cell">SKU</th>
              <th className="hidden py-2 font-normal sm:table-cell">Códigos de barras</th>
              <th className="py-2 text-right font-normal">Precio</th>
              {verMargen && <th className="py-2 pl-4 text-right font-normal">Margen</th>}
            </tr>
          </thead>
          <tbody>
            {variantes.map((v) => (
              <tr key={v.id} className="border-t align-top">
                <td className="py-3 pr-4 wrap-anywhere">
                  {v.variante}
                  <span className="block text-xs text-muted-foreground sm:hidden">
                    {[v.sku, ...v.codigosBarras].join(' · ')}
                  </span>
                </td>
                <td className="hidden py-3 pr-4 wrap-anywhere sm:table-cell">{v.sku}</td>
                <td className="hidden py-3 pr-4 wrap-anywhere sm:table-cell">
                  {v.codigosBarras.join(', ') || '—'}
                </td>
                <td className="py-3 text-right tabular-nums">{formato.importe(v.precioVenta)}</td>
                {verMargen && (
                  <td className="py-3 pl-4 text-right tabular-nums">
                    <Margen margen={v.margen} />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  )
}

// Cuánto hay de cada lote (HU-02-39), primero el que vence antes.
function Lotes({
  lotes: { lista, sinLote },
  unidad,
  de,
  onIdentificar,
}: {
  lotes: { lista: Lote[]; sinLote: string }
  unidad: UnidadMedida
  // De qué producto y dónde, para los lectores de pantalla.
  de: string
  // Sin permiso para ajustar, no se puede.
  onIdentificar?: () => void
}) {
  const formato = useFormato()
  const suelto = Number(sinLote)
  return (
    <ul
      aria-label={`Lotes de ${de}`}
      className="grid max-w-md gap-1 rounded-lg bg-muted/50 px-3 py-2 text-xs"
    >
      {lista.map(({ id, codigo, vencimiento, cantidad, vencido }) => (
        <li key={id} className="flex items-baseline justify-between gap-3">
          <span className="min-w-0 wrap-anywhere">
            <span className="font-medium">{codigo}</span>{' '}
            <span className={vencido ? 'font-medium text-destructive' : 'text-muted-foreground'}>
              {vencido ? 'venció' : 'vence'} el {formato.dia(vencimiento)}
            </span>
          </span>
          <span className="whitespace-nowrap tabular-nums">
            {formatearCantidad(cantidad, unidad)}
          </span>
        </li>
      ))}
      {suelto !== 0 && (
        <li className="flex items-baseline justify-between gap-3">
          <span>
            {suelto > 0 ? 'Sin lote' : 'Salió de más, sin lote'}
            {suelto > 0 && onIdentificar && (
              <>
                {' · '}
                <button type="button" className="underline" onClick={onIdentificar}>
                  Indicar el lote
                </button>
              </>
            )}
          </span>
          <span
            className={`whitespace-nowrap tabular-nums ${suelto < 0 ? 'text-destructive' : ''}`}
          >
            {formatearCantidad(sinLote, unidad)}
          </span>
        </li>
      )}
    </ul>
  )
}

// advertencia: se guardó, pero hay algo para revisar.
type Resultado = { texto: string; advertencia: boolean }

function Stock({
  producto,
  stock,
}: {
  producto: ProductoDetallado
  stock: StockDetallado[]
}) {
  const { data: activa } = useSucursalActiva()
  const { puede } = usePermisos()
  // El formulario abierto y en qué fila.
  const [editando, setEditando] = useState<{
    clave: string
    que: 'ajuste' | 'ubicacion' | 'lotes' | 'reserva'
  } | null>(null)
  const [resultado, setResultado] = useState<Resultado | null>(null)
  const { activo, nombre, unidadMedida } = producto
  const variasSucursales = stock.some((s) => s.sucursales.length > 1)
  // Uno inactivo no se cambia hasta reactivarlo.
  const operables =
    activo && puede('stock.ajustar')
      ? (activa?.disponibles.filter((s) => !s.soloConsulta).map((s) => s.id) ?? [])
      : []

  const dondeReservar = useDondeReservar()
  const reservables = activo ? dondeReservar.map((s) => s.id) : []
  const conAcciones = operables.length > 0 || reservables.length > 0

  const fila = (
    { id, variante }: StockDetallado,
    sucursal: StockDetallado['sucursales'][number],
    titulo: string,
    sangria = '',
  ) => {
    const clave = `${id} ${sucursal.id}`
    const abierto = editando?.clave === clave ? editando.que : null
    const deQue = conVariante({ nombre, variante })
    const enCual = variasSucursales ? ` en ${sucursal.nombre}` : ''
    return (
      <Fragment key={clave}>
        <tr className="border-t align-top">
          <td className={`py-3 pr-4 wrap-anywhere ${sangria}`}>
            {titulo}
            <Ubicacion ubicacion={sucursal.ubicacion} />
          </td>
          <CeldasStock stock={sucursal} unidad={unidadMedida} alto="py-3" />
          {conAcciones && (
            <td className="py-3 text-right">
              <div className="flex flex-col items-end gap-1 sm:flex-row sm:justify-end">
                {(
                  [
                    { que: 'ajuste', titulo: 'Ajustar stock', Icono: Diff, donde: operables },
                    {
                      que: 'ubicacion',
                      titulo: 'Cambiar ubicación',
                      Icono: MapPin,
                      donde: operables,
                    },
                    {
                      que: 'reserva',
                      titulo: 'Reservar',
                      Icono: BookmarkPlus,
                      donde: reservables,
                    },
                  ] as const
                )
                  .filter(({ donde }) => donde.includes(sucursal.id))
                  .map(({ que, titulo, Icono }) => (
                    <Button
                      key={que}
                      size="icon-xs"
                      variant="ghost"
                      title={titulo}
                      aria-label={`${titulo} de ${deQue} en ${sucursal.nombre}`}
                      aria-expanded={abierto === que}
                      onClick={() => {
                        setResultado(null)
                        setEditando(abierto === que ? null : { clave, que })
                      }}
                    >
                      <Icono aria-hidden />
                    </Button>
                  ))}
              </div>
            </td>
          )}
        </tr>
        {sucursal.lotes && Number(sucursal.cantidad) !== 0 && (
          <tr>
            <td colSpan={TODO_EL_ANCHO} className={`pb-3 ${sangria}`}>
              <Lotes
                lotes={sucursal.lotes}
                unidad={unidadMedida}
                de={`${deQue} en ${sucursal.nombre}`}
                onIdentificar={
                  operables.includes(sucursal.id)
                    ? () => {
                        setResultado(null)
                        setEditando({ clave, que: 'lotes' })
                      }
                    : undefined
                }
              />
            </td>
          </tr>
        )}
        {abierto && (
          <tr className="bg-muted/40">
            <td colSpan={TODO_EL_ANCHO} className="p-3">
              {abierto === 'ajuste' ? (
                <AjusteStock
                  producto={{ id, nombre, variante, unidadMedida }}
                  sucursal={sucursal}
                  cantidad={sucursal.cantidad}
                  onGuardado={({ stock: queda, enNegativo }) => {
                    setEditando(null)
                    setResultado({
                      texto: `Ajustamos el stock de ${deQue}${enCual}: ahora hay ${formatearCantidad(queda, unidadMedida)}.${enNegativo ? ' Quedó en negativo: revisalo cuando puedas.' : ''}`,
                      advertencia: enNegativo,
                    })
                  }}
                  onCancelar={() => setEditando(null)}
                />
              ) : abierto === 'reserva' ? (
                <ReservarStock
                  producto={{ id, nombre, variante, unidadMedida }}
                  sucursal={sucursal}
                  stock={sucursal}
                  onGuardado={(texto) => {
                    setEditando(null)
                    setResultado({ texto, advertencia: false })
                  }}
                  onCancelar={() => setEditando(null)}
                />
              ) : abierto === 'lotes' ? (
                <IdentificarLotes
                  producto={{ id, nombre, variante, unidadMedida }}
                  sucursalId={sucursal.id}
                  sinLote={sucursal.lotes?.sinLote ?? '0'}
                  onGuardado={() => {
                    setEditando(null)
                    setResultado({
                      texto: `Guardamos los lotes de ${deQue}${enCual}.`,
                      advertencia: false,
                    })
                  }}
                  onCancelar={() => setEditando(null)}
                />
              ) : (
                <UbicacionStock
                  productoId={id}
                  sucursalId={sucursal.id}
                  actual={sucursal.ubicacion}
                  onGuardado={() => {
                    setEditando(null)
                    setResultado({
                      texto: `Guardamos la ubicación de ${deQue}${enCual}.`,
                      advertencia: false,
                    })
                  }}
                  onCancelar={() => setEditando(null)}
                />
              )}
            </td>
          </tr>
        )}
      </Fragment>
    )
  }
  const filaTotal = (
    titulo: string,
    { total, reservado, disponible }: StockDetallado,
    estilo: string,
  ) => (
    <tr className={`border-t ${estilo}`}>
      <td className="py-3 pr-4 font-medium wrap-anywhere">{titulo}</td>
      <td className="py-3 pr-4 text-right font-medium tabular-nums">
        {formatearCantidad(total, unidadMedida)}
        <Reservado reservado={reservado} disponible={disponible} unidad={unidadMedida} />
      </td>
      <td colSpan={TODO_EL_ANCHO} />
    </tr>
  )

  return (
    <Card>
      <CardHeader>
        <CardTitle>{variasSucursales ? 'Stock por sucursal' : 'Stock'}</CardTitle>
        {!activo && (
          <CardDescription>
            El producto está inactivo: su stock no se puede ajustar hasta reactivarlo.
          </CardDescription>
        )}
      </CardHeader>
      <CardContent className="grid gap-4">
        {resultado && (
          <p
            role="status"
            className={`text-sm ${resultado.advertencia ? 'rounded-lg bg-amber-50 p-3 text-amber-900' : 'text-muted-foreground'}`}
          >
            {resultado.texto}
          </p>
        )}
        {stock.every((s) => !s.sucursales.length) ? (
          <p className="text-sm text-muted-foreground">
            Todavía no tenés una sucursal asignada. Pedile a un administrador que te asigne la tuya
            para ver su stock.
          </p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left align-bottom text-muted-foreground">
              <tr>
                <th className="py-2 font-normal">
                  {producto.conVariantes ? 'Variante' : 'Sucursal'}
                </th>
                <th className="py-2 pr-4 text-right font-normal">Stock</th>
                <th className="hidden py-2 pr-4 text-right font-normal sm:table-cell">Mínimo</th>
                <th className="hidden py-2 pr-4 text-right font-normal sm:table-cell">Máximo</th>
                <th className="py-2 font-normal">Estado</th>
                {conAcciones && (
                  <th>
                    <span className="sr-only">Acciones</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {stock.map((uno) => {
                const { id, variante, sucursales } = uno
                if (variante === null) {
                  return (
                    <Fragment key={id}>
                      {sucursales.map((s) => fila(uno, s, s.nombre))}
                      {variasSucursales && filaTotal('Total', uno, '')}
                    </Fragment>
                  )
                }
                // Con una sola sucursal no hace falta aclarar cuál es.
                if (!variasSucursales) return sucursales.map((s) => fila(uno, s, variante))
                return (
                  <Fragment key={id}>
                    {filaTotal(variante, uno, 'bg-muted/40')}
                    {sucursales.map((s) => fila(uno, s, s.nombre, 'pl-5'))}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        )}
      </CardContent>
    </Card>
  )
}

// Cada entrega en camino (HU-02-41). Va aparte del stock: suma cuando se recibe.
function PorLlegar({ stock, unidad }: { stock: StockDetallado[]; unidad: UnidadMedida }) {
  const entregas = stock.flatMap(({ variante, porLlegar }) =>
    porLlegar.map((entrega) => ({ ...entrega, variante })),
  )
  if (!entregas.length) return null
  return (
    <Card>
      <CardHeader>
        <CardTitle>Por llegar</CardTitle>
        <CardDescription>No está en el stock: se suma cuando se recibe.</CardDescription>
      </CardHeader>
      <CardContent>
        <table className="w-full text-sm">
          <thead className="text-left align-bottom text-muted-foreground">
            <tr>
              <th className="py-2 font-normal">Desde y hacia</th>
              <th className="py-2 pr-4 text-right font-normal">Cantidad</th>
              <th className="py-2 font-normal">Llegada estimada</th>
            </tr>
          </thead>
          <tbody>
            {entregas.map((e) => (
              <tr key={`${e.transferenciaId} ${e.variante}`} className="border-t align-top">
                <td className="py-3 pr-4 wrap-anywhere">
                  <Link
                    to={`/stock/transferencias/${e.transferenciaId}`}
                    className="font-medium hover:underline"
                  >
                    {e.origen} <span aria-hidden>→</span>
                    <span className="sr-only">a</span> {e.sucursal}
                  </Link>
                  {e.variante && (
                    <span className="block text-xs text-muted-foreground">{e.variante}</span>
                  )}
                </td>
                <td className="py-3 pr-4 text-right tabular-nums">
                  {formatearCantidad(e.cantidad, unidad)}
                </td>
                <td className="py-3">
                  <LlegadaEstimada fechaEstimada={e.fechaEstimada} atrasada={e.atrasada} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  )
}

function FilaMovimiento({
  movimiento,
  unidad,
  conSucursal,
}: {
  movimiento: Movimiento
  unidad: UnidadMedida
  conSucursal: boolean
}) {
  const formato = useFormato()
  const { autor, cantidad, creadoEn, observacion, stockResultante, sucursal, variante } =
    movimiento
  const donde = [variante, conSucursal && sucursal].filter(Boolean).join(' · ')
  return (
    <tr className="border-t align-top">
      <td className="py-3 pr-4">
        {formato.fecha(creadoEn, true)}
        <span className="block text-xs wrap-anywhere text-muted-foreground">{autor}</span>
      </td>
      <td className="py-3 pr-4 wrap-anywhere">
        <QueMovimiento movimiento={movimiento} unidad={unidad} />
        {donde && <span className="block text-xs text-muted-foreground">{donde}</span>}
        {observacion && <span className="block text-xs text-muted-foreground">{observacion}</span>}
      </td>
      <td className="py-3 pr-4 text-right tabular-nums">
        {Number(cantidad) > 0 && '+'}
        {formatearCantidad(cantidad, unidad)}
      </td>
      <td className="py-3 text-right tabular-nums">{formatearCantidad(stockResultante, unidad)}</td>
    </tr>
  )
}

function Movimientos({
  producto: { id, unidadMedida },
  conSucursal,
}: {
  producto: ProductoDetallado
  conSucursal: boolean
}) {
  const [completo, setCompleto] = useState(false)
  const [pedida, setPedida] = useState(1)
  const { data, error, isPlaceholderData } = useMovimientos(id, pedida)
  const visibles = completo ? data?.movimientos : data?.movimientos.slice(0, ULTIMOS)

  return (
    <Card>
      <CardHeader>
        <CardTitle>{completo ? 'Historial de movimientos' : 'Últimos movimientos'}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4 text-sm">
        {!data && !error && <p>Cargando…</p>}
        {!data && error && (
          <p role="alert" className="text-destructive">
            {mensajeDeError(
              error,
              'No pudimos cargar los movimientos. Probá de nuevo en unos minutos.',
            )}
          </p>
        )}
        {data?.total === 0 && (
          <p className="text-muted-foreground">Todavía no tiene movimientos de stock.</p>
        )}
        {data && data.total > 0 && (
          <table
            aria-busy={isPlaceholderData}
            className={`w-full transition-opacity ${isPlaceholderData ? 'opacity-60' : ''}`}
          >
            <thead className="text-left align-bottom text-muted-foreground">
              <tr>
                <th className="py-2 font-normal">Fecha</th>
                <th className="py-2 pr-4 font-normal">Movimiento</th>
                <th className="py-2 pr-4 text-right font-normal">Cantidad</th>
                <th className="py-2 text-right font-normal">Quedó</th>
              </tr>
            </thead>
            <tbody>
              {visibles?.map((movimiento) => (
                <FilaMovimiento
                  key={movimiento.id}
                  movimiento={movimiento}
                  unidad={unidadMedida}
                  conSucursal={conSucursal}
                />
              ))}
            </tbody>
          </table>
        )}
        {data && data.total > ULTIMOS && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              aria-expanded={completo}
              onClick={() => {
                setCompleto(!completo)
                setPedida(1)
              }}
            >
              {completo ? 'Ver solo los últimos' : `Ver historial completo (${data.total})`}
            </Button>
            {completo && (
              <Button variant="outline" size="sm" asChild>
                <Link to={`/stock/movimientos?producto=${id}`}>Filtrar o exportar</Link>
              </Button>
            )}
            {completo && data.paginas > 1 && (
              <nav aria-label="Páginas del historial" className="ml-auto flex items-center gap-2">
                <span role="status" className="text-muted-foreground">
                  Página {data.pagina} de {data.paginas}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={data.pagina === 1}
                  onClick={() => setPedida(data.pagina - 1)}
                >
                  Anterior
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={data.pagina === data.paginas}
                  onClick={() => setPedida(data.pagina + 1)}
                >
                  Siguiente
                </Button>
              </nav>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

// HU-02-22. Igual que el historial de precios si el plan no lo incluye.
function ImprimirEtiquetas({ id }: { id: string }) {
  const { data: mios } = usePermisos()
  const incluido = mios?.plan?.funciones.includes('PRODUCTOS_AVANZADOS')
  if (!incluido && !mios?.rol?.esAdministrador) return null
  return (
    <Button variant="outline" asChild>
      <Link to={`/productos/etiquetas?producto=${id}`}>
        {incluido ? <Tag aria-hidden /> : <Lock aria-hidden />} Etiquetas
      </Link>
    </Button>
  )
}

function Detalle({ producto }: { producto: ProductoDetallado }) {
  const { puede } = usePermisos()
  const { state } = useLocation() as { state: { listado?: string } | null }
  const { activo, id, nombre, stock, variantes } = producto
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4">
          <ImagenProducto
            producto={producto}
            tamano="grande"
            alt={`Imagen de ${nombre}`}
            className="size-20 sm:size-32"
          />
          <div className="min-w-0">
            <h1 className="text-xl font-medium wrap-anywhere">{nombre}</h1>
            {!activo && (
              <span className="mt-1 inline-block rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                Inactivo
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {activo && <ImprimirEtiquetas id={id} />}
          {puede('productos.editar') && (
            <>
              <Button variant="outline" asChild>
                <Link
                  to={`/productos/nuevo?duplicar=${id}`}
                  state={{ listado: state?.listado }}
                >
                  <Copy aria-hidden /> Duplicar
                </Link>
              </Button>
              <Button variant="outline" asChild>
                <Link
                  to={`/productos/${id}/editar`}
                  state={{ listado: state?.listado, desdeDetalle: true }}
                >
                  <Pencil aria-hidden /> Editar
                </Link>
              </Button>
            </>
          )}
        </div>
      </div>
      <div className="grid items-start gap-6 md:grid-cols-2">
        <Datos producto={producto} />
        <Precios producto={producto} />
      </div>
      {variantes.length > 0 && <Variantes variantes={variantes} />}
      <Presentaciones producto={producto} />
      {stock && (
        <>
          <Stock producto={producto} stock={stock} />
          {stock.some((s) => Number(s.reservado) > 0) && (
            <Link
              to={`/stock/reservas?${new URLSearchParams({ buscar: producto.sku })}`}
              className="w-fit text-sm underline"
            >
              Ver las reservas de este producto
            </Link>
          )}
          <PorLlegar stock={stock} unidad={producto.unidadMedida} />
          <Movimientos
            producto={producto}
            conSucursal={stock.some((s) => s.sucursales.length > 1)}
          />
        </>
      )}
    </>
  )
}

// Todo lo de un producto en una pantalla (HU-02-03).
export function DetalleProductoPage() {
  const { id = '' } = useParams()
  const listado = useRutaListado()
  const { guardado } = (useLocation().state as EstadoListado) ?? {}
  const { data: producto, error } = useDetalleProducto(id)

  return (
    <div className="mx-auto grid max-w-5xl gap-6 p-6">
      <Link
        to={listado}
        className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden /> Productos
      </Link>
      {guardado && <Aviso>{`Guardamos los cambios de ${guardado}.`}</Aviso>}
      {!producto && !error && <p>Cargando…</p>}
      {!producto && error && (
        <p role="alert" className="text-destructive">
          {isAxiosError(error) && error.response?.status === 404
            ? 'No encontramos ese producto.'
            : mensajeDeError(
                error,
                'No pudimos cargar el producto. Probá de nuevo en unos minutos.',
              )}
        </p>
      )}
      {producto && <Detalle key={producto.id} producto={producto} />}
    </div>
  )
}
