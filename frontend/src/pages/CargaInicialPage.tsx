import { useMutation, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { ArrowLeft } from 'lucide-react'
import { type KeyboardEvent, useEffect, useState } from 'react'
import { Link, useBlocker } from 'react-router-dom'
import { AvisoError, MensajeCampo } from '@/components/AvisosFormulario'
import { Buscador, FiltroCategoria, Paginas, Vacio } from '@/components/Listado'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { nombreCompleto } from '@/lib/categorias'
import { api } from '@/lib/api'
import { ESTILO_SELECT } from '@/lib/estilos'
import { formatearCantidad, leerCantidad, UNIDADES, type UnidadMedida } from '@/lib/productos'
import {
  conVariante,
  type FiltrosCarga,
  type ProductoPorCargar,
  useCargaInicial,
} from '@/lib/stock'
import { type SucursalPropia, useSucursalActiva } from '@/lib/sucursales'

const SIN_FILTROS: FiltrosCarga = { buscar: '', categoria: '', pagina: 1 }

// El mismo que el backend (carga-inicial.dto.ts).
const MAXIMO = 200

type Escrita = { producto: ProductoPorCargar; texto: string }
// Por id de producto.
type Escritas = Record<string, Escrita>

function errorDe(texto: string, unidad: UnidadMedida) {
  const cantidad = leerCantidad(texto)
  if (cantidad === null) return 'Ingresá un número, con hasta 3 decimales'
  if (cantidad === 0) return 'Si no tenés, dejalo vacío'
  if (unidad === 'UNIDAD' && !Number.isInteger(cantidad)) return 'Tiene que ser un número entero'
  return undefined
}

// Con Enter se pasa a la cantidad siguiente, para cargar de corrido.
function alSiguiente(e: KeyboardEvent<HTMLInputElement>) {
  if (e.key !== 'Enter') return
  e.preventDefault()
  const campos = [...document.querySelectorAll<HTMLInputElement>('input[data-cantidad]')]
  campos[campos.indexOf(e.currentTarget) + 1]?.focus()
}

function Fila({
  producto,
  texto,
  onEscribir,
}: {
  producto: ProductoPorCargar
  texto: string
  onEscribir: (texto: string) => void
}) {
  // Mientras escribe no se corrige: "1," todavía no terminó.
  const [escribiendo, setEscribiendo] = useState(false)
  const { unidadMedida, conMovimientos } = producto
  const error = texto && !escribiendo ? errorDe(texto, unidadMedida) : undefined
  return (
    <tr className="border-t align-top">
      <td className="py-3 pr-4">
        <span className="font-medium wrap-anywhere">{producto.nombre}</span>
        {producto.variante && (
          <span className="wrap-anywhere text-muted-foreground"> ({producto.variante})</span>
        )}
        <span className="block text-xs wrap-anywhere text-muted-foreground md:hidden">
          {producto.sku}
        </span>
      </td>
      <td className="hidden py-3 pr-4 wrap-anywhere md:table-cell">{producto.sku}</td>
      <td className="hidden py-3 pr-4 wrap-anywhere lg:table-cell">
        {producto.categoria ? nombreCompleto(producto.categoria) : '—'}
      </td>
      <td className="w-44 py-2 sm:w-64">
        {conMovimientos ? (
          <div className="py-1">
            {formatearCantidad(producto.cantidad, unidadMedida)}
            <span className="block text-xs text-muted-foreground">
              Ya tiene movimientos: para cambiarlo,{' '}
              <Link
                to={`/stock?${new URLSearchParams({ buscar: producto.sku })}`}
                className="underline"
              >
                usá un ajuste
              </Link>
              .
            </span>
          </div>
        ) : (
          <div className="grid gap-1">
            <div className="flex items-center gap-2">
              <Input
                data-cantidad
                className="w-24"
                inputMode="decimal"
                autoComplete="off"
                aria-label={`Cantidad inicial de ${conVariante(producto)}`}
                aria-invalid={!!error}
                value={texto}
                onChange={(e) => {
                  setEscribiendo(true)
                  onEscribir(e.target.value)
                }}
                onBlur={() => setEscribiendo(false)}
                onKeyDown={alSiguiente}
              />
              <span className="text-muted-foreground">{UNIDADES[unidadMedida].por}</span>
            </div>
            <MensajeCampo error={error} />
          </div>
        )}
      </td>
    </tr>
  )
}

// Lo que se va a guardar, de todas las páginas y búsquedas.
function Revision({
  sucursal,
  escritas,
  onGuardado,
  onRechazados,
  onVolver,
}: {
  sucursal: SucursalPropia
  escritas: Escrita[]
  onGuardado: () => void
  onRechazados: (productoIds: string[]) => void
  onVolver: () => void
}) {
  const queryClient = useQueryClient()
  const guardar = useMutation({
    mutationFn: () =>
      api.post('/stock/carga-inicial', {
        sucursalId: sucursal.id,
        productos: escritas.map(({ producto, texto }) => ({
          productoId: producto.id,
          cantidad: leerCantidad(texto),
        })),
      }),
    onSuccess: async () => {
      void queryClient.invalidateQueries({ queryKey: ['productos'] })
      await queryClient.invalidateQueries({ queryKey: ['stock'] })
      onGuardado()
    },
    onError: (error) => {
      // Otra persona los cargó mientras tanto: se sacan y se puede guardar el resto.
      if (!isAxiosError<{ codigo?: string; productoIds?: string[] }>(error)) return
      const { codigo, productoIds } = error.response?.data ?? {}
      if (codigo !== 'CON_MOVIMIENTOS' || !productoIds) return
      void queryClient.invalidateQueries({ queryKey: ['stock'] })
      onRechazados(productoIds)
    },
  })
  return (
    <Card>
      <CardContent className="grid gap-4">
        <div>
          <h2 className="font-medium">Revisá las cantidades de {sucursal.nombre}</h2>
          <p className="text-sm text-muted-foreground">
            La carga inicial se hace una sola vez por producto. Después, se corrige con un
            ajuste.
          </p>
        </div>
        {escritas.length > 0 && (
          <table className="w-full text-sm">
            <tbody>
              {escritas.map(({ producto, texto }) => (
                <tr key={producto.id} className="border-t">
                  <td className="py-2 pr-4 wrap-anywhere">{conVariante(producto)}</td>
                  <td className="py-2 text-right whitespace-nowrap tabular-nums">
                    {formatearCantidad(leerCantidad(texto) ?? 0, producto.unidadMedida)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {guardar.isError && (
          <AvisoError
            error={guardar.error}
            generico="No pudimos guardar la carga. Probá de nuevo en unos minutos."
          />
        )}
        <div className="flex flex-wrap gap-2">
          {escritas.length > 0 && (
            <Button disabled={guardar.isPending} onClick={() => guardar.mutate()}>
              {guardar.isPending ? 'Guardando…' : 'Guardar carga inicial'}
            </Button>
          )}
          <Button variant="ghost" disabled={guardar.isPending} onClick={onVolver}>
            Seguir editando
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

function Carga({
  sucursal,
  escritas,
  onEscritas,
}: {
  sucursal: SucursalPropia
  // Se mantienen al cambiar de página, de filtro o de sucursal.
  escritas: Escritas
  onEscritas: (cambiar: (antes: Escritas) => Escritas) => void
}) {
  const [filtros, setFiltros] = useState(SIN_FILTROS)
  const carga = useCargaInicial(sucursal.id, filtros)
  const [revisando, setRevisando] = useState(false)
  const [aviso, setAviso] = useState('')
  const lista = Object.values(escritas)
  const conError = lista.filter((e) => errorDe(e.texto, e.producto.unidadMedida))
  const hayEscritas = lista.length > 0
  const cambiar = (cambio: Partial<FiltrosCarga>) =>
    setFiltros({ ...filtros, pagina: 1, ...cambio })

  const quitar = (ids: string[]) =>
    onEscritas((antes) =>
      Object.fromEntries(Object.entries(antes).filter(([id]) => !ids.includes(id))),
    )
  const escribir = (producto: ProductoPorCargar, texto: string) => {
    setAviso('')
    if (texto.trim()) onEscritas((antes) => ({ ...antes, [producto.id]: { producto, texto } }))
    else quitar([producto.id])
  }

  if (revisando) {
    return (
      <Revision
        sucursal={sucursal}
        escritas={lista}
        onGuardado={() => {
          onEscritas(() => ({}))
          setRevisando(false)
          setFiltros(SIN_FILTROS)
          setAviso(
            lista.length === 1
              ? `Cargamos el stock inicial de ${conVariante(lista[0].producto)}.`
              : `Cargamos el stock inicial de ${lista.length} productos.`,
          )
        }}
        onRechazados={quitar}
        onVolver={() => setRevisando(false)}
      />
    )
  }
  if (carga.isPending) return <p>Cargando…</p>
  if (carga.isError) {
    return (
      <AvisoError
        error={carga.error}
        generico="No pudimos cargar los productos. Probá de nuevo en unos minutos."
      />
    )
  }
  if (!carga.data.hayProductos) {
    return (
      <Vacio
        titulo="Todavía no hay productos activos"
        detalle="Primero cargá tus productos; después, acá, cuánto tenés de cada uno."
      />
    )
  }
  return (
    // Sin recorte: la barra para guardar queda siempre a la vista.
    <Card className="overflow-visible">
      <CardContent className="grid gap-4">
        <div className="flex flex-wrap items-end gap-3">
          <Buscador buscar={filtros.buscar} onBuscar={(buscar) => cambiar({ buscar })} />
          <FiltroCategoria
            categoria={filtros.categoria}
            onElegir={(categoria) => cambiar({ categoria })}
          />
        </div>
        {aviso && (
          <p role="status" className="text-sm text-muted-foreground">
            {aviso}{' '}
            <Link to="/stock" className="underline">
              Ver el inventario
            </Link>
          </p>
        )}
        {carga.data.total === 0 ? (
          <div role="status" className="grid justify-items-center gap-3 py-8 text-center">
            <p className="text-muted-foreground">No hay productos con estos filtros.</p>
            <Button variant="outline" onClick={() => cambiar(SIN_FILTROS)}>
              Quitar filtros
            </Button>
          </div>
        ) : (
          <>
            <table
              aria-busy={carga.isPlaceholderData}
              className={`w-full text-sm transition-opacity ${carga.isPlaceholderData ? 'opacity-60' : ''}`}
            >
              <thead className="text-left text-muted-foreground">
                <tr>
                  <th className="py-2 font-normal">Producto</th>
                  <th className="hidden py-2 font-normal md:table-cell">SKU</th>
                  <th className="hidden py-2 font-normal lg:table-cell">Categoría</th>
                  <th className="py-2 font-normal">Cantidad</th>
                </tr>
              </thead>
              <tbody>
                {carga.data.productos.map((producto) => (
                  <Fila
                    key={producto.id}
                    producto={producto}
                    texto={escritas[producto.id]?.texto ?? ''}
                    onEscribir={(texto) => escribir(producto, texto)}
                  />
                ))}
              </tbody>
            </table>
            <Paginas lista={carga.data} onIr={(pagina) => cambiar({ pagina })} />
          </>
        )}
        {hayEscritas && (
          <div className="sticky bottom-2 -mx-1 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-muted p-3 text-sm">
            <p className="font-medium">
              {lista.length === 1 ? '1 producto con cantidad' : `${lista.length} productos con cantidad`}
            </p>
            <Button
              size="sm"
              disabled={conError.length > 0 || lista.length > MAXIMO}
              onClick={() => {
                setAviso('')
                setRevisando(true)
                window.scrollTo({ top: 0 })
              }}
            >
              Revisar y guardar
            </Button>
            <Button size="sm" variant="ghost" onClick={() => onEscritas(() => ({}))}>
              Borrar cantidades
            </Button>
            {conError.length > 0 && (
              <p role="alert" className="w-full text-destructive">
                {/* Pueden estar en otra página. */}
                Corregí la cantidad de {conError.map((e) => conVariante(e.producto)).join(', ')}.
              </p>
            )}
            {lista.length > MAXIMO && (
              <p role="alert" className="w-full text-destructive">
                Podés guardar hasta {MAXIMO} productos a la vez: borrá algunos y cargalos después.
              </p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

// Antes de perder lo escrito, avisa si se va a otra pantalla. Al cerrar o recargar la
// pestaña, pregunta el navegador.
function SinGuardar() {
  const salida = useBlocker(
    ({ currentLocation, nextLocation }) => currentLocation.pathname !== nextLocation.pathname,
  )
  useEffect(() => {
    const avisar = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', avisar)
    return () => window.removeEventListener('beforeunload', avisar)
  }, [])
  if (salida.state !== 'blocked') return null
  return (
    <div
      role="alert"
      className="sticky top-2 z-10 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900"
    >
      <p className="font-medium">Tenés cantidades sin guardar.</p>
      <Button size="sm" onClick={() => salida.reset()}>
        Seguir cargando
      </Button>
      <Button size="sm" variant="ghost" onClick={() => salida.proceed()}>
        Salir sin guardar
      </Button>
    </div>
  )
}

// Las cantidades con las que arranca una sucursal (HU-02-24).
export function CargaInicialPage() {
  const activa = useSucursalActiva()
  const [elegida, setElegida] = useState('')
  // Las de cada sucursal van aparte: al pasar de una a otra no se mezclan.
  const [escritas, setEscritas] = useState<Record<string, Escritas>>({})
  const operables = activa.data?.disponibles.filter((s) => !s.soloConsulta) ?? []
  // La de la barra superior o, si se ven todas, la que se elija acá.
  const id = activa.data?.sucursal?.id ?? elegida
  const sucursal =
    operables.length === 1 && !activa.data?.sucursal
      ? operables[0]
      : operables.find((s) => s.id === id)
  const variasSucursales = (activa.data?.disponibles.length ?? 0) > 1

  return (
    <div className="mx-auto grid max-w-4xl gap-6 p-6">
      {Object.values(escritas).some((e) => Object.keys(e).length > 0) && <SinGuardar />}
      <div>
        <Link
          to="/stock"
          className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden /> Inventario
        </Link>
        <h1 className="text-xl font-medium">Cargar stock inicial</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Escribí cuánto hay de cada producto
          {variasSucursales && sucursal ? ` en ${sucursal.nombre}` : ' en el local'}. Lo que dejes
          vacío queda para después.
        </p>
      </div>
      {activa.isPending && <p>Cargando…</p>}
      {activa.isError && (
        <AvisoError
          error={activa.error}
          generico="No pudimos cargar tus sucursales. Probá de nuevo en unos minutos."
        />
      )}
      {activa.data && !activa.data.sucursal && operables.length > 1 && (
        <div className="grid justify-items-start gap-2">
          <Label htmlFor="sucursal-carga">Sucursal</Label>
          <select
            id="sucursal-carga"
            className={ESTILO_SELECT}
            value={elegida}
            onChange={(e) => setElegida(e.target.value)}
          >
            <option value="">Elegí una sucursal</option>
            {operables.map((s) => (
              <option key={s.id} value={s.id}>
                {s.nombre}
              </option>
            ))}
          </select>
        </div>
      )}
      {activa.data?.disponibles.length === 0 && (
        <Vacio
          titulo="Todavía no tenés una sucursal asignada"
          detalle="Pedile a un administrador que te asigne la tuya para cargar su stock."
        />
      )}
      {activa.data?.sucursal?.soloConsulta && (
        <Vacio
          titulo="Tu plan no incluye esta sucursal"
          detalle="Podés consultar su stock, pero no cargarlo. Elegí otra en la barra superior."
        />
      )}
      {sucursal && (
        <Carga
          key={sucursal.id}
          sucursal={sucursal}
          escritas={escritas[sucursal.id] ?? {}}
          onEscritas={(cambiar) =>
            setEscritas((antes) => ({
              ...antes,
              [sucursal.id]: cambiar(antes[sucursal.id] ?? {}),
            }))
          }
        />
      )}
    </div>
  )
}
