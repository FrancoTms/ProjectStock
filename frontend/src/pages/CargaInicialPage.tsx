import { useMutation, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { ArrowLeft } from 'lucide-react'
import { type KeyboardEvent, useState } from 'react'
import { Link } from 'react-router-dom'
import { AvisoError, MensajeCampo } from '@/components/AvisosFormulario'
import { ElegirPresentacion } from '@/components/ElegirPresentacion'
import { ElegirSucursal } from '@/components/ElegirSucursal'
import { Buscador, FiltroCategoria, Paginas, Vacio } from '@/components/Listado'
import { LotesEntrada } from '@/components/LotesEntrada'
import { SinGuardar } from '@/components/SinGuardar'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { nombreCompleto } from '@/lib/categorias'
import { api } from '@/lib/api'
import { LOTE_VACIO, leerLotes, type LoteEscrito } from '@/lib/lotes'
import { useFormato } from '@/lib/preferencias'
import {
  aBulto,
  enUnidades,
  nombrePresentacion,
  type Presentacion,
  presentacionCambiada,
} from '@/lib/presentaciones'
import { formatearCantidad, leerCantidad } from '@/lib/productos'
import {
  conVariante,
  type FiltrosCarga,
  type ProductoPorCargar,
  useCargaInicial,
} from '@/lib/stock'
import { type SucursalPropia, useSucursalParaOperar } from '@/lib/sucursales'

const SIN_FILTROS: FiltrosCarga = { buscar: '', categoria: '', pagina: 1 }

// El mismo que el backend (carga-inicial.dto.ts).
const MAXIMO = 200

type Escrita = {
  producto: ProductoPorCargar
  texto: string
  // En qué se escribió (HU-02-09). null = en la unidad del producto.
  presentacion: Presentacion | null
  // De qué lotes es (HU-02-39). Solo con control de vencimiento.
  lotes: LoteEscrito[]
}
// Por id de producto.
type Escritas = Record<string, Escrita>

const SIN_ESCRIBIR = { texto: '', presentacion: null, lotes: [LOTE_VACIO] }

function errorDe({ producto, texto, presentacion }: Escrita) {
  const cantidad = leerCantidad(texto)
  if (cantidad === null) return 'Ingresá un número, con hasta 3 decimales'
  if (cantidad === 0) return 'Si no tenés, dejalo vacío'
  if ((presentacion || producto.unidadMedida === 'UNIDAD') && !Number.isInteger(cantidad)) {
    return 'Tiene que ser un número entero'
  }
  return undefined
}

// En la unidad del producto.
const cantidadDe = ({ texto, presentacion }: Escrita) =>
  (presentacion ? enUnidades(texto, presentacion) : leerCantidad(texto)) ?? 0

const lotesDe = (escrita: Escrita) =>
  escrita.producto.controlaVencimiento
    ? leerLotes(escrita.lotes, cantidadDe(escrita), escrita.producto.unidadMedida)
    : undefined

// Con Enter se pasa a la cantidad siguiente, para cargar de corrido.
function alSiguiente(e: KeyboardEvent<HTMLInputElement>) {
  if (e.key !== 'Enter') return
  e.preventDefault()
  const campos = [...document.querySelectorAll<HTMLInputElement>('input[data-cantidad]')]
  campos[campos.indexOf(e.currentTarget) + 1]?.focus()
}

function Fila({
  escrita,
  marcarLotes,
  onEscribir,
}: {
  escrita: Escrita
  // Ya se quiso guardar: se marca lo que falta.
  marcarLotes: boolean
  onEscribir: (cambio: Partial<Escrita>) => void
}) {
  const { producto, texto, presentacion, lotes } = escrita
  // Mientras escribe no se corrige: "1," todavía no terminó.
  const [escribiendo, setEscribiendo] = useState(false)
  const { unidadMedida, conMovimientos } = producto
  const error = texto && !escribiendo ? errorDe(escrita) : undefined
  // Debajo, a todo el ancho: al lado de la cantidad no entran en un celular.
  const conLotes =
    !conMovimientos && producto.controlaVencimiento && !!texto.trim() && !errorDe(escrita)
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
        </td>
        <td className="hidden py-3 pr-4 wrap-anywhere md:table-cell">{producto.sku}</td>
        <td className="hidden py-3 pr-4 wrap-anywhere lg:table-cell">
          {producto.categoria ? nombreCompleto(producto.categoria) : '—'}
        </td>
        <td className="w-52 py-2 sm:w-72">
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
              <div className="flex flex-wrap items-center gap-2">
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
                    onEscribir({ texto: e.target.value })
                  }}
                  onBlur={() => setEscribiendo(false)}
                  onKeyDown={alSiguiente}
                />
                <ElegirPresentacion
                  presentaciones={producto.presentaciones}
                  elegida={presentacion}
                  unidad={unidadMedida}
                  de={conVariante(producto)}
                  onElegir={(elegida) => onEscribir({ presentacion: elegida })}
                />
              </div>
              <MensajeCampo
                error={error}
                ayuda={
                  presentacion && texto && !errorDe(escrita)
                    ? `Son ${formatearCantidad(cantidadDe(escrita), unidadMedida)}`
                    : undefined
                }
              />
            </div>
          )}
        </td>
      </tr>
      {conLotes && (
        <tr>
          <td colSpan={4} className="pb-4">
            <LotesEntrada
              lotes={lotes}
              unidad={unidadMedida}
              de={conVariante(producto)}
              error={marcarLotes ? lotesDe(escrita)?.error : undefined}
              onCambiar={(nuevos) => onEscribir({ lotes: nuevos })}
            />
          </td>
        </tr>
      )}
    </>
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
  const formato = useFormato()
  const guardar = useMutation({
    mutationFn: () =>
      api.post('/stock/carga-inicial', {
        sucursalId: sucursal.id,
        productos: escritas.map((escrita) => ({
          productoId: escrita.producto.id,
          cantidad: leerCantidad(escrita.texto),
          bulto: aBulto(escrita.presentacion),
          lotes: lotesDe(escrita)?.lotes,
        })),
      }),
    onSuccess: async () => {
      void queryClient.invalidateQueries({ queryKey: ['productos'] })
      await queryClient.invalidateQueries({ queryKey: ['stock'] })
      onGuardado()
    },
    onError: (error) => {
      // Con otra equivalencia, lo que se escribió sería otra cantidad: se vuelve a cargar.
      const cambiada = presentacionCambiada(error)
      if (cambiada) {
        void queryClient.invalidateQueries({ queryKey: ['stock'] })
        onRechazados([cambiada])
        return
      }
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
              {escritas.map((escrita) => {
                const { producto, texto, presentacion } = escrita
                return (
                  <tr key={producto.id} className="border-t">
                    <td className="py-2 pr-4 wrap-anywhere">
                      {conVariante(producto)}
                      {lotesDe(escrita)?.lotes.map((l) => (
                        <span key={l.codigo} className="block text-xs text-muted-foreground">
                          {l.codigo} · vence {formato.dia(l.vencimiento)} ·{' '}
                          {formatearCantidad(l.cantidad, producto.unidadMedida)}
                        </span>
                      ))}
                    </td>
                    <td className="py-2 text-right whitespace-nowrap tabular-nums">
                      {formatearCantidad(cantidadDe(escrita), producto.unidadMedida)}
                      {presentacion && (
                        <span className="block text-xs text-muted-foreground">
                          {texto.trim()} × {nombrePresentacion(presentacion, producto.unidadMedida)}
                        </span>
                      )}
                    </td>
                  </tr>
                )
              })}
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
  const lista = Object.values(escritas).filter((e) => e.texto.trim())
  const conError = lista.filter(errorDe)
  const sinLotes = lista.filter((e) => !errorDe(e) && lotesDe(e)?.error)
  const [marcarLotes, setMarcarLotes] = useState(false)
  const hayEscritas = lista.length > 0
  const cambiar = (cambio: Partial<FiltrosCarga>) =>
    setFiltros({ ...filtros, pagina: 1, ...cambio })

  const quitar = (ids: string[]) =>
    onEscritas((antes) =>
      Object.fromEntries(Object.entries(antes).filter(([id]) => !ids.includes(id))),
    )
  const escribir = (escrita: Escrita) => {
    setAviso('')
    const { producto, texto, presentacion } = escrita
    // Si se eligió la presentación antes que la cantidad, también se guarda.
    if (texto.trim() || presentacion) {
      onEscritas((antes) => ({ ...antes, [producto.id]: escrita }))
    } else quitar([producto.id])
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
                {carga.data.productos.map((producto) => {
                  const escrita = { ...(escritas[producto.id] ?? SIN_ESCRIBIR), producto }
                  return (
                    <Fila
                      key={producto.id}
                      escrita={escrita}
                      marcarLotes={marcarLotes}
                      onEscribir={(cambio) => escribir({ ...escrita, ...cambio })}
                    />
                  )
                })}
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
                setMarcarLotes(sinLotes.length > 0)
                if (sinLotes.length) return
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
            {marcarLotes && sinLotes.length > 0 && (
              <p role="alert" className="w-full text-destructive">
                Revisá los lotes de {sinLotes.map((e) => conVariante(e.producto)).join(', ')}.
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

// Las cantidades con las que arranca una sucursal (HU-02-24).
export function CargaInicialPage() {
  const { sucursal, variasSucursales, ...eleccion } = useSucursalParaOperar()
  // Las de cada sucursal van aparte: al pasar de una a otra no se mezclan.
  const [escritas, setEscritas] = useState<Record<string, Escritas>>({})

  return (
    <div className="mx-auto grid max-w-4xl gap-6 p-6">
      {Object.values(escritas).some((e) => Object.values(e).some(({ texto }) => texto.trim())) && (
        <SinGuardar que="cantidades" />
      )}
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
      <ElegirSucursal {...eleccion} para="cargar" />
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
