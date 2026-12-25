import { ArrowLeft, X } from 'lucide-react'
import { type ReactNode, useId, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { AccesoDenegado } from '@/components/AccesoDenegado'
import { AgregarProductos } from '@/components/AgregarProductos'
import { AvisoError, MensajeCampo } from '@/components/AvisosFormulario'
import { FiltroCategoria, FiltroMarca, Paginas } from '@/components/Listado'
import { SinGuardar } from '@/components/SinGuardar'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  type Cambio,
  cambiaAlReves,
  cambiaronLosPrecios,
  leerCambio,
  MAXIMO_SELECCION,
  type PedidoPrecios,
  type ProductoRevisado,
  type Que,
  REDONDEOS,
  type RevisionPrecios,
  type Sentido,
  SENTIDOS,
  type Tipo,
  useActualizarPrecios,
  useRevisarPrecios,
} from '@/lib/actualizacion-precios'
import { ESTILO_SELECT } from '@/lib/estilos'
import { usePermisos } from '@/lib/permisos'
import { porcentaje, variacion } from '@/lib/precios'
import { useFormato } from '@/lib/preferencias'
import { leerId, useProductos } from '@/lib/productos'

const POR_PAGINA = 50

const numeros = new Intl.NumberFormat('es-AR')

const cuantos = (cantidad: number) =>
  `${numeros.format(cantidad)} ${cantidad === 1 ? 'producto' : 'productos'}`

type Elegido = { id: string; sku: string; nombre: string; variante: null }

type Formulario = {
  alcance: PedidoPrecios['alcance']
  categoriaId: string
  marcaId: string
  elegidos: Elegido[]
  que: Que
  baja: boolean
  tipo: Tipo
  texto: string
  redondeo: number
  sentido: Sentido
}

type Cambiar = (cambio: Partial<Formulario>) => void

function Opcion({
  nombre,
  elegida,
  onElegir,
  children,
}: {
  nombre: string
  elegida: boolean
  onElegir: () => void
  children: ReactNode
}) {
  return (
    <label className="flex items-start gap-2 text-sm">
      <input type="radio" name={nombre} className="mt-1" checked={elegida} onChange={onElegir} />
      <span>{children}</span>
    </label>
  )
}

function Seleccion({
  elegidos,
  ocupado,
  onCambiar,
}: {
  elegidos: Elegido[]
  ocupado: boolean
  onCambiar: Cambiar
}) {
  const [buscar, setBuscar] = useState('')
  const encontrados = useProductos(
    {
      buscar,
      categoria: '',
      marca: '',
      estado: 'activos',
      stock: '',
      orden: 'nombre',
      direccion: 'asc',
      pagina: 1,
    },
    !!buscar,
  )
  return (
    <div className="grid gap-4">
      <AgregarProductos
        buscar={buscar}
        onBuscar={setBuscar}
        resultado={{
          ...encontrados,
          data: encontrados.data?.productos.map(
            ({ id, sku, nombre }): Elegido => ({ id, sku, nombre, variante: null }),
          ),
        }}
        detalle={({ id, sku }) =>
          elegidos.some((p) => p.id === id) ? `${sku} · Ya está en la lista` : sku
        }
        deshabilitado={ocupado}
        onAgregar={(producto) => {
          if (elegidos.some((p) => p.id === producto.id)) return
          onCambiar({ elegidos: [producto, ...elegidos] })
        }}
      />
      {elegidos.length > 0 && (
        <div className="grid gap-2 text-sm">
          <p role="status" className="font-medium">
            {cuantos(elegidos.length)} en la lista
          </p>
          <ul className="grid max-h-80 overflow-y-auto rounded-lg border">
            {elegidos.map(({ id, nombre, sku }) => (
              <li key={id} className="flex items-center gap-3 border-t px-3 py-2 first:border-t-0">
                <span className="min-w-0 flex-1 wrap-anywhere">
                  {nombre}
                  <span className="block text-xs text-muted-foreground">{sku}</span>
                </span>
                <Button
                  size="icon-xs"
                  variant="ghost"
                  disabled={ocupado}
                  title="Quitar"
                  aria-label={`Quitar ${nombre} de la lista`}
                  onClick={() => onCambiar({ elegidos: elegidos.filter((p) => p.id !== id) })}
                >
                  <X aria-hidden />
                </Button>
              </li>
            ))}
          </ul>
          {elegidos.length > MAXIMO_SELECCION && (
            <p role="alert" className="text-destructive">
              Podés elegir hasta {MAXIMO_SELECCION} productos: quitá algunos.
            </p>
          )}
        </div>
      )}
    </div>
  )
}

function QueProductos({
  datos: { alcance, categoriaId, marcaId, elegidos },
  error,
  ocupado,
  onCambiar,
}: {
  datos: Formulario
  error?: string
  ocupado: boolean
  onCambiar: Cambiar
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>1. Elegí los productos</CardTitle>
        <CardDescription>Solo se actualizan los que están activos.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <fieldset className="grid gap-2" disabled={ocupado}>
          <legend className="sr-only">Qué productos se actualizan</legend>
          <Opcion
            nombre="alcance"
            elegida={alcance === 'FILTRO'}
            onElegir={() => onCambiar({ alcance: 'FILTRO' })}
          >
            Todos, o los de una categoría o una marca
          </Opcion>
          <Opcion
            nombre="alcance"
            elegida={alcance === 'SELECCION'}
            onElegir={() => onCambiar({ alcance: 'SELECCION' })}
          >
            Los que elija uno por uno
          </Opcion>
        </fieldset>
        {alcance === 'FILTRO' ? (
          <fieldset className="flex flex-wrap items-end gap-3" disabled={ocupado}>
            <FiltroCategoria
              categoria={categoriaId}
              onElegir={(categoria) => onCambiar({ categoriaId: categoria })}
            />
            <FiltroMarca marca={marcaId} onElegir={(marca) => onCambiar({ marcaId: marca })} />
          </fieldset>
        ) : (
          <Seleccion elegidos={elegidos} ocupado={ocupado} onCambiar={onCambiar} />
        )}
        <MensajeCampo error={error} />
      </CardContent>
    </Card>
  )
}

const QUE: { valor: Que; titulo: string; permisos: string[] }[] = [
  { valor: 'PRECIO', titulo: 'El precio de venta', permisos: ['precios.editar'] },
  { valor: 'COSTO', titulo: 'El costo', permisos: ['costos.ver'] },
  { valor: 'AMBOS', titulo: 'El costo y el precio', permisos: ['precios.editar', 'costos.ver'] },
]

function CuantoCambia({
  datos: { que, baja, tipo, texto, redondeo, sentido },
  opciones,
  error,
  ocupado,
  onCambiar,
  onVer,
}: {
  datos: Formulario
  // Las que permite su rol.
  opciones: typeof QUE
  error?: string
  ocupado: boolean
  onCambiar: Cambiar
  onVer: () => void
}) {
  const id = useId()
  const formato = useFormato()
  return (
    <Card>
      <CardHeader>
        <CardTitle>2. Elegí cuánto cambian</CardTitle>
        <CardDescription>Los importes son con IVA incluido.</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            onVer()
          }}
        >
          <fieldset className="grid gap-5" disabled={ocupado}>
            <fieldset className="grid gap-2">
              <legend className="mb-2 text-sm font-medium">¿Qué se actualiza?</legend>
              {opciones.map(({ valor, titulo }) => (
                <Opcion
                  key={valor}
                  nombre="que"
                  elegida={que === valor}
                  onElegir={() => onCambiar({ que: valor })}
                >
                  {titulo}
                </Opcion>
              ))}
            </fieldset>
            <div className="grid gap-2">
              <div className="flex flex-wrap items-end gap-3">
                <div className="grid gap-2">
                  <Label htmlFor={`${id}-baja`}>Cambio</Label>
                  <select
                    id={`${id}-baja`}
                    className={ESTILO_SELECT}
                    value={baja ? 'baja' : 'aumento'}
                    onChange={(e) => onCambiar({ baja: e.target.value === 'baja' })}
                  >
                    <option value="aumento">Aumentar</option>
                    <option value="baja">Bajar</option>
                  </select>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor={`${id}-tipo`}>En</Label>
                  <select
                    id={`${id}-tipo`}
                    className={ESTILO_SELECT}
                    value={tipo}
                    onChange={(e) => onCambiar({ tipo: e.target.value as Tipo })}
                  >
                    <option value="PORCENTAJE">Porcentaje (%)</option>
                    <option value="MONTO">Monto fijo</option>
                  </select>
                </div>
                <div className="grid w-32 gap-2">
                  <Label htmlFor={`${id}-valor`}>
                    {tipo === 'PORCENTAJE' ? 'Porcentaje' : 'Monto'}
                  </Label>
                  <Input
                    id={`${id}-valor`}
                    inputMode="decimal"
                    autoComplete="off"
                    maxLength={20}
                    placeholder={tipo === 'PORCENTAJE' ? '10' : '500'}
                    aria-invalid={!!error}
                    aria-describedby={`${id}-ayuda`}
                    value={texto}
                    onChange={(e) => onCambiar({ texto: e.target.value })}
                  />
                </div>
              </div>
              <div id={`${id}-ayuda`}>
                <MensajeCampo error={error} />
              </div>
            </div>
            {que !== 'COSTO' && (
              <div className="grid gap-2">
                <div className="flex flex-wrap items-end gap-3">
                  <div className="grid gap-2">
                    <Label htmlFor={`${id}-redondeo`}>Redondear el precio de venta</Label>
                    <select
                      id={`${id}-redondeo`}
                      className={ESTILO_SELECT}
                      value={redondeo}
                      onChange={(e) => onCambiar({ redondeo: Number(e.target.value) })}
                    >
                      {REDONDEOS.map((valor) => (
                        <option key={valor} value={valor}>
                          {valor === 0 ? 'Sin redondear' : `A múltiplos de ${formato.importe(valor)}`}
                        </option>
                      ))}
                    </select>
                  </div>
                  {redondeo > 0 && (
                    <div className="grid gap-2">
                      <Label htmlFor={`${id}-sentido`}>Hacia dónde</Label>
                      <select
                        id={`${id}-sentido`}
                        className={ESTILO_SELECT}
                        value={sentido}
                        onChange={(e) => onCambiar({ sentido: e.target.value as Sentido })}
                      >
                        {Object.entries(SENTIDOS).map(([valor, titulo]) => (
                          <option key={valor} value={valor}>
                            {titulo}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
                {que === 'AMBOS' && <MensajeCampo ayuda="El costo queda con sus centavos." />}
              </div>
            )}
            <div>
              <Button type="submit">{ocupado ? 'Calculando…' : 'Ver cómo quedan'}</Button>
            </div>
          </fieldset>
        </form>
      </CardContent>
    </Card>
  )
}

// Lo nuevo y, debajo, lo que había. Si no cambia, atenuado.
function Importe({ antes, despues }: Cambio<string | null>) {
  const formato = useFormato()
  if (despues === null) return <span className="text-muted-foreground">Sin cargar</span>
  if (Number(antes) === Number(despues)) {
    return <span className="text-muted-foreground">{formato.importe(despues)}</span>
  }
  const cambio = variacion(Number(antes), Number(despues))
  return (
    <>
      <span className="font-medium">{formato.importe(despues)}</span>
      {cambio !== null && (
        <span className="block text-xs">
          {cambio > 0 && '+'}
          {porcentaje(cambio)}
        </span>
      )}
      <span className="block text-xs text-muted-foreground">
        Antes: {formato.importe(antes ?? 0)}
      </span>
    </>
  )
}

function Precio({
  precio,
  margen,
  bajoCosto,
}: Pick<ProductoRevisado, 'precio' | 'margen' | 'bajoCosto'>) {
  return (
    <>
      <Importe {...precio} />
      {margen && margen.despues !== null && (
        <span
          className={`block text-xs ${bajoCosto ? 'font-medium text-destructive' : 'text-muted-foreground'}`}
        >
          Margen: {porcentaje(margen.despues)}
        </span>
      )}
    </>
  )
}

function Fila({
  fila,
  conCosto,
  ocupado,
  onQuitar,
}: {
  fila: ProductoRevisado
  conCosto: boolean
  ocupado: boolean
  onQuitar: (id: string) => void
}) {
  const { costo, problema, variantes } = fila
  // De uno que no se actualiza no hay nada que comparar.
  const columnas = conCosto ? 2 : 1
  return (
    <>
      <tr className="border-t align-top">
        <td className="py-3 pr-4">
          <span className="font-medium wrap-anywhere">{fila.nombre}</span>
          <span className="block text-xs wrap-anywhere text-muted-foreground">{fila.sku}</span>
          {variantes.length > 0 && (
            <span className="block text-xs text-muted-foreground">Precio general</span>
          )}
        </td>
        {problema ? (
          <td colSpan={columnas} className="py-3 pr-2 text-right text-muted-foreground">
            No se actualiza: {problema.charAt(0).toLowerCase() + problema.slice(1)}
          </td>
        ) : (
          <>
            {conCosto && (
              <td className="py-3 pr-4 text-right tabular-nums">{costo && <Importe {...costo} />}</td>
            )}
            <td className="py-3 pr-2 text-right tabular-nums">
              <Precio
                {...fila}
                // El producto entero queda marcado también si es por una de sus variantes.
                bajoCosto={fila.bajoCosto && Number(fila.margen?.despues) < 0}
              />
            </td>
          </>
        )}
        <td className="py-3 text-right">
          <Button
            size="icon-xs"
            variant="ghost"
            disabled={ocupado}
            title="Quitar"
            aria-label={`Quitar ${fila.nombre} de la actualización`}
            onClick={() => onQuitar(fila.id)}
          >
            <X aria-hidden />
          </Button>
        </td>
      </tr>
      {!problema &&
        variantes.map((variante) => (
          <tr key={variante.id} className="align-top">
            <td className="pr-4 pb-3 pl-4">
              <span className="wrap-anywhere">{variante.variante}</span>
              <span className="block text-xs wrap-anywhere text-muted-foreground">
                {variante.sku}
              </span>
            </td>
            {conCosto && <td />}
            <td className="pr-2 pb-3 text-right tabular-nums">
              <Precio {...variante} />
            </td>
            <td />
          </tr>
        ))}
    </>
  )
}

type Filtro = 'todos' | 'bajoCosto' | 'alReves' | 'problema'

function VistaPrevia({
  revision: { filas, huella, resumen },
  pedido,
  ocupado,
  guardando,
  error,
  onQuitar,
  onConfirmar,
}: {
  revision: RevisionPrecios
  pedido: PedidoPrecios
  // Se está volviendo a calcular o guardando.
  ocupado: boolean
  guardando: boolean
  error: unknown
  onQuitar: (id: string) => void
  onConfirmar: (aunqueBajoCosto: boolean) => void
}) {
  const [filtro, setFiltro] = useState<Filtro>('todos')
  const [pagina, setPagina] = useState(1)
  // Vale solo para lo que se está viendo: con otra vista previa se vuelve a pedir.
  const [aceptada, setAceptada] = useState('')
  const aceptado = aceptada === huella
  const alReves = (fila: ProductoRevisado) => !fila.problema && cambiaAlReves(fila, pedido.valor)
  const cuantosAlReves = filas.filter(alReves).length
  const incluye: Record<Filtro, (fila: ProductoRevisado) => boolean> = {
    todos: () => true,
    bajoCosto: (fila) => !fila.problema && !!fila.bajoCosto,
    alReves,
    problema: (fila) => fila.problema !== null,
  }
  const filtros: { valor: Filtro; texto: string; cantidad: number }[] = [
    { valor: 'todos', texto: 'Todos', cantidad: filas.length },
    { valor: 'bajoCosto', texto: 'Por debajo del costo', cantidad: resumen.bajoCosto },
    {
      valor: 'alReves',
      texto: pedido.valor > 0 ? 'Bajan por el redondeo' : 'Suben por el redondeo',
      cantidad: cuantosAlReves,
    },
    { valor: 'problema', texto: 'No se actualizan', cantidad: resumen.sinCambiar },
  ]
  // Al quitar el último de un filtro, se vuelve a ver todo.
  const elegido = filtros.some((f) => f.valor === filtro && f.cantidad) ? filtro : 'todos'
  const visibles = filas.filter(incluye[elegido])
  const paginas = Math.max(1, Math.ceil(visibles.length / POR_PAGINA))
  const actual = Math.min(pagina, paginas)
  const conCosto = pedido.que !== 'PRECIO'

  return (
    <Card>
      <CardHeader>
        <CardTitle>3. Revisá y confirmá</CardTitle>
        <CardDescription>Todavía no cambiamos ningún precio.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <p role="status">
          {filas.length === 0
            ? 'No hay productos activos para actualizar con lo que elegiste.'
            : resumen.actualizar === 0
              ? 'No se actualiza ningún producto.'
              : `${resumen.actualizar === 1 ? 'Se actualiza' : 'Se actualizan'} ${cuantos(resumen.actualizar)}.`}
          {resumen.sinCambiar > 0 &&
            resumen.actualizar > 0 &&
            ` ${cuantos(resumen.sinCambiar)} ${resumen.sinCambiar === 1 ? 'queda' : 'quedan'} como ${resumen.sinCambiar === 1 ? 'está' : 'están'}.`}
        </p>
        {cuantosAlReves > 0 && (
          <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
            Por el redondeo, {cuantos(cuantosAlReves)}{' '}
            {pedido.valor > 0
              ? cuantosAlReves === 1
                ? 'queda más barato que antes'
                : 'quedan más baratos que antes'
              : cuantosAlReves === 1
                ? 'queda más caro que antes'
                : 'quedan más caros que antes'}
            . Probá redondear a un múltiplo más chico.
          </p>
        )}
        {resumen.bajoCosto > 0 && (
          <label className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
            <input
              type="checkbox"
              className="mt-1"
              disabled={ocupado}
              checked={aceptado}
              onChange={(e) => setAceptada(e.target.checked ? huella : '')}
            />
            <span>
              <span className="font-medium">
                {cuantos(resumen.bajoCosto)}{' '}
                {resumen.bajoCosto === 1 ? 'queda' : 'quedan'} con el precio por debajo del costo.
              </span>{' '}
              Quiero {resumen.bajoCosto === 1 ? 'actualizarlo' : 'actualizarlos'} igual, aunque
              pierda plata en cada venta.
            </span>
          </label>
        )}
        {error !== null && (
          <AvisoError
            error={error}
            generico="No pudimos actualizar los precios. Probá de nuevo en unos minutos."
          />
        )}
        {resumen.actualizar > 0 && (
          <div>
            <Button
              disabled={ocupado || (resumen.bajoCosto > 0 && !aceptado)}
              onClick={() => onConfirmar(aceptado)}
            >
              {guardando ? 'Actualizando…' : `Actualizar ${cuantos(resumen.actualizar)}`}
            </Button>
          </div>
        )}
        {filas.length > 0 && (
          <>
            {filtros.filter((f) => f.cantidad > 0).length > 1 && (
              <div role="group" aria-label="Qué productos se ven" className="flex flex-wrap gap-2">
                {filtros
                  .filter(({ cantidad }) => cantidad > 0)
                  .map(({ valor, texto, cantidad }) => (
                    <Button
                      key={valor}
                      size="sm"
                      variant={elegido === valor ? 'default' : 'outline'}
                      aria-pressed={elegido === valor}
                      onClick={() => {
                        setFiltro(valor)
                        setPagina(1)
                      }}
                    >
                      {texto} ({numeros.format(cantidad)})
                    </Button>
                  ))}
              </div>
            )}
            <table
              aria-busy={ocupado}
              className={`w-full text-sm transition-opacity ${ocupado ? 'opacity-60' : ''}`}
            >
              <thead className="text-left align-bottom text-muted-foreground">
                <tr>
                  <th className="py-2 pr-4 font-normal">Producto</th>
                  {conCosto && <th className="py-2 pr-4 text-right font-normal">Costo</th>}
                  <th className="py-2 pr-2 text-right font-normal">Precio de venta</th>
                  <th>
                    <span className="sr-only">Quitar</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {visibles.slice((actual - 1) * POR_PAGINA, actual * POR_PAGINA).map((fila) => (
                  <Fila
                    key={fila.id}
                    fila={fila}
                    conCosto={conCosto}
                    ocupado={ocupado}
                    onQuitar={onQuitar}
                  />
                ))}
              </tbody>
            </table>
            <Paginas
              lista={{ pagina: actual, paginas, total: visibles.length }}
              onIr={setPagina}
            />
          </>
        )}
      </CardContent>
    </Card>
  )
}

// Cambia el costo o el precio de muchos productos a la vez (HU-02-12). No se guarda nada
// hasta confirmar lo que se ve en la vista previa.
export function ActualizarPreciosPage() {
  const { puede } = usePermisos()
  const opciones = QUE.filter(({ permisos }) => puede(...permisos))
  // Con los filtros que traía el listado.
  const [params] = useSearchParams()
  const [datos, setDatos] = useState<Formulario>(() => ({
    alcance: 'FILTRO',
    categoriaId: leerId(params, 'categoria'),
    marcaId: leerId(params, 'marca'),
    elegidos: [],
    que: opciones[0]?.valor ?? 'PRECIO',
    baja: false,
    tipo: 'PORCENTAJE',
    texto: '',
    redondeo: 0,
    sentido: 'CERCANO',
  }))
  const [errores, setErrores] = useState<{ productos?: string; valor?: string }>({})
  // Lo que se está viendo, con lo que se pidió para calcularlo. Queda a la vista mientras
  // se vuelve a calcular.
  const [vista, setVista] = useState<{
    pedido: PedidoPrecios
    revision: RevisionPrecios
  } | null>(null)
  const revisar = useRevisarPrecios()
  const actualizar = useActualizarPrecios()
  const ocupado = revisar.isPending || actualizar.isPending

  if (!opciones.length) return <AccesoDenegado />

  // Con otros datos, lo que se veía ya no vale.
  const cambiar: Cambiar = (cambio) => {
    setDatos((antes) => ({ ...antes, ...cambio }))
    setErrores({})
    setVista(null)
    revisar.reset()
    actualizar.reset()
  }
  const revisarCon = (pedido: PedidoPrecios, alTerminar?: () => void) =>
    revisar.mutate(pedido, {
      onSuccess: (revision) => {
        setVista({ pedido, revision })
        alTerminar?.()
      },
    })
  const ver = () => {
    const { alcance, categoriaId, marcaId, elegidos, que, baja, tipo, texto } = datos
    const sinElegir = alcance === 'SELECCION' && !elegidos.length
    const { valor, error } = leerCambio(texto, tipo, baja)
    setErrores({ productos: sinElegir ? 'Agregá al menos un producto' : undefined, valor: error })
    if (sinElegir || valor === undefined) return
    actualizar.reset()
    revisarCon({
      alcance,
      categoriaId,
      marcaId,
      excluidos: [],
      ...(alcance === 'SELECCION' && { productoIds: elegidos.map((p) => p.id) }),
      que,
      tipo,
      valor,
      redondeo: que === 'COSTO' ? 0 : datos.redondeo,
      sentido: datos.sentido,
    })
  }
  const quitar = (id: string) => {
    if (!vista) return
    const { pedido } = vista
    actualizar.reset()
    if (pedido.alcance === 'FILTRO') {
      return revisarCon({ ...pedido, excluidos: [...pedido.excluidos, id] })
    }
    const elegidos = datos.elegidos.filter((p) => p.id !== id)
    if (!elegidos.length) return cambiar({ elegidos })
    revisarCon({ ...pedido, productoIds: elegidos.map((p) => p.id) }, () =>
      setDatos({ ...datos, elegidos }),
    )
  }
  const confirmar = (aunqueBajoCosto: boolean) => {
    if (!vista) return
    const { pedido, revision } = vista
    actualizar.mutate(
      { ...pedido, huella: revision.huella, aunqueBajoCosto },
      {
        onSuccess: () => window.scrollTo({ top: 0 }),
        onError: (fallo) => {
          // Se vuelve a mostrar cómo quedan; el aviso sigue a la vista.
          if (cambiaronLosPrecios(fallo)) revisarCon(pedido)
        },
      },
    )
  }

  return (
    <div className="mx-auto grid max-w-4xl gap-6 p-6">
      {!!vista?.revision.resumen.actualizar && !actualizar.isSuccess && (
        <SinGuardar que="una actualización de precios" />
      )}
      <div>
        <Link
          to="/productos"
          className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden /> Productos
        </Link>
        <h1 className="text-xl font-medium">Actualizar precios</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Cambiá muchos a la vez. Antes de confirmar ves cómo queda cada uno.
        </p>
      </div>
      {actualizar.isSuccess ? (
        <Card>
          <CardHeader>
            <CardTitle>Listo, actualizamos los precios</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            <p role="status">
              {actualizar.data.actualizados === 1 ? 'Cambió' : 'Cambiaron'}{' '}
              {cuantos(actualizar.data.actualizados)}.
              {puede('costos.ver') && ' Cada cambio quedó en el historial de precios del producto.'}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button asChild>
                <Link to="/productos">Ver los productos</Link>
              </Button>
              <Button variant="outline" onClick={() => cambiar({ texto: '', elegidos: [] })}>
                Hacer otra actualización
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <>
          <QueProductos
            datos={datos}
            error={errores.productos}
            ocupado={ocupado}
            onCambiar={cambiar}
          />
          <CuantoCambia
            datos={datos}
            opciones={opciones}
            error={errores.valor}
            ocupado={ocupado}
            onCambiar={cambiar}
            onVer={ver}
          />
          {revisar.isError && (
            <AvisoError
              error={revisar.error}
              generico="No pudimos calcular los precios. Probá de nuevo en unos minutos."
            />
          )}
          {vista && (
            <VistaPrevia
              {...vista}
              ocupado={ocupado}
              guardando={actualizar.isPending}
              error={actualizar.error}
              onQuitar={quitar}
              onConfirmar={confirmar}
            />
          )}
        </>
      )}
    </div>
  )
}
