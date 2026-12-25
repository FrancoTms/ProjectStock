import { ArrowLeft, Download, FileSpreadsheet } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { AvisoError, MensajeCampo } from '@/components/AvisosFormulario'
import { Paginas } from '@/components/Listado'
import { SinGuardar } from '@/components/SinGuardar'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { ESTILO_SELECT } from '@/lib/estilos'
import {
  ACCIONES_FILA,
  type AccionFila,
  cambioDesdeLaRevision,
  copiar,
  errorDeArchivo,
  type FilaRevisada,
  guardarRechazadas,
  type OpcionesImportacion,
  type ResultadoImportacion,
  type Revision,
  useBajarPlantilla,
  useImportar,
  useRevisarImportacion,
} from '@/lib/importacion'
import { usePermisos } from '@/lib/permisos'
import { formatearCantidad } from '@/lib/productos'
import { type SucursalPropia, useSucursalActiva } from '@/lib/sucursales'

const POR_PAGINA = 50

const numeros = new Intl.NumberFormat('es-AR')

const cuantos = (cantidad: number, uno: string, varios: string) =>
  `${numeros.format(cantidad)} ${cantidad === 1 ? uno : varios}`

function Plantilla() {
  const bajar = useBajarPlantilla()
  return (
    <Card>
      <CardHeader>
        <CardTitle>1. Completá la plantilla</CardTitle>
        <CardDescription>
          Un producto por fila. Para crearlo alcanza con el nombre, la unidad de medida y el precio
          de venta. La hoja Ayuda explica cada columna. También podés usar tu propia planilla si
          los títulos coinciden.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid justify-items-start gap-3">
        <Button variant="outline" disabled={bajar.isPending} onClick={() => bajar.mutate()}>
          <Download aria-hidden /> {bajar.isPending ? 'Preparando…' : 'Descargar plantilla'}
        </Button>
        {bajar.isError && (
          <AvisoError
            error={bajar.error}
            generico="No pudimos descargar la plantilla. Probá de nuevo en unos minutos."
          />
        )}
      </CardContent>
    </Card>
  )
}

const EXISTENTES = [
  {
    valor: 'omitir',
    titulo: 'Omitirlos',
    detalle: 'Quedan como están y se importan solo los nuevos.',
  },
  {
    valor: 'actualizar',
    titulo: 'Actualizarlos',
    detalle: 'Se cambia lo que traiga el archivo. Una celda vacía no borra nada.',
  },
] as const

function Opciones({
  opciones,
  sucursales,
  deshabilitadas,
  onCambiar,
}: {
  opciones: OpcionesImportacion
  // Para elegir dónde va el stock inicial. Con una sola no se pregunta.
  sucursales: SucursalPropia[]
  deshabilitadas: boolean
  onCambiar: (cambio: Partial<OpcionesImportacion>) => void
}) {
  return (
    <>
      <fieldset className="grid gap-2" disabled={deshabilitadas}>
        <legend className="mb-2 text-sm font-medium">
          Si un producto ya existe, por su SKU o su código de barras
        </legend>
        {EXISTENTES.map(({ valor, titulo, detalle }) => (
          <label key={valor} className="flex items-start gap-2 text-sm">
            <input
              type="radio"
              name="existentes"
              className="mt-1"
              checked={opciones.existentes === valor}
              onChange={() => onCambiar({ existentes: valor })}
            />
            <span>
              {titulo}
              <span className="block text-muted-foreground">{detalle}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {sucursales.length > 1 && (
        <div className="grid justify-items-start gap-2">
          <Label htmlFor="sucursal-stock">Sucursal del stock inicial</Label>
          <select
            id="sucursal-stock"
            className={`${ESTILO_SELECT} max-w-full`}
            disabled={deshabilitadas}
            value={opciones.sucursalId}
            onChange={(e) => onCambiar({ sucursalId: e.target.value })}
          >
            <option value="">No cargar stock</option>
            {sucursales.map((s) => (
              <option key={s.id} value={s.id}>
                {s.nombre}
              </option>
            ))}
          </select>
        </div>
      )}
    </>
  )
}

function ElegirArchivo({
  nombre,
  deshabilitado,
  onElegir,
}: {
  // El que ya se eligió.
  nombre?: string
  deshabilitado: boolean
  onElegir: (archivo: File) => void
}) {
  const campo = useRef<HTMLInputElement>(null)
  const [error, setError] = useState<string>()
  const elegir = async (elegido: File | undefined) => {
    if (!elegido) return
    const problema = errorDeArchivo(elegido)
    setError(problema ?? undefined)
    if (problema) return
    try {
      onElegir(await copiar(elegido))
    } catch {
      setError('No pudimos leer el archivo: si está abierto en otro programa, cerralo')
    }
  }
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant={nombre ? 'outline' : 'default'}
          disabled={deshabilitado}
          onClick={() => campo.current?.click()}
        >
          <FileSpreadsheet aria-hidden /> {nombre ? 'Elegir otro archivo' : 'Elegir archivo'}
        </Button>
        {nombre && <span className="text-sm wrap-anywhere">{nombre}</span>}
        <input
          ref={campo}
          type="file"
          accept=".xlsx,.csv"
          aria-label="Archivo para importar"
          className="hidden"
          onChange={(e) => {
            void elegir(e.target.files?.[0])
            // Para poder elegir el mismo después de corregirlo.
            e.target.value = ''
          }}
        />
      </div>
      <MensajeCampo error={error} ayuda="En .xlsx o .csv, con hasta 5.000 productos y 5 MB." />
    </div>
  )
}

function BotonRechazadas({ rechazadas, cuantas }: { rechazadas: string; cuantas: number }) {
  return (
    <Button variant="outline" onClick={() => guardarRechazadas(rechazadas)}>
      <Download aria-hidden /> Descargar{' '}
      {cuantas === 1 ? 'la fila con errores' : `las ${numeros.format(cuantas)} filas con errores`}
    </Button>
  )
}

function Detalle({ fila }: { fila: FilaRevisada }) {
  const { errores, advertencias, cambios, stock, unidadMedida } = fila
  return (
    <ul className="grid gap-1 wrap-anywhere">
      {errores.map((texto) => (
        <li key={texto} className="text-destructive">
          {texto}.
        </li>
      ))}
      {advertencias.map((texto) => (
        <li key={texto} className="text-amber-900">
          {texto}.
        </li>
      ))}
      {cambios.map(({ campo, antes, despues }) => (
        <li key={campo}>
          <span className="text-muted-foreground">{campo}:</span> {antes ?? 'sin cargar'}{' '}
          <span aria-label="pasa a">→</span> {despues}
        </li>
      ))}
      {stock !== null && unidadMedida && (
        <li>
          <span className="text-muted-foreground">Stock inicial:</span>{' '}
          {formatearCantidad(stock, unidadMedida)}
        </li>
      )}
    </ul>
  )
}

type Filtro = AccionFila | 'todas' | 'advertencias'

function Filas({ revision: { filas, resumen } }: { revision: Revision }) {
  // Primero lo que hay que corregir.
  const [filtro, setFiltro] = useState<Filtro>(resumen.rechazar ? 'rechazar' : 'todas')
  const [pagina, setPagina] = useState(1)
  const filtros: { valor: Filtro; texto: string; cantidad: number }[] = [
    { valor: 'todas', texto: 'Todas', cantidad: filas.length },
    { valor: 'rechazar', texto: 'Con errores', cantidad: resumen.rechazar },
    { valor: 'advertencias', texto: 'Para revisar', cantidad: resumen.conAdvertencias },
    { valor: 'crear', texto: 'Nuevos', cantidad: resumen.crear },
    { valor: 'actualizar', texto: 'Se actualizan', cantidad: resumen.actualizar },
    { valor: 'igual', texto: 'Sin cambios', cantidad: resumen.igual },
    { valor: 'omitir', texto: 'Se omiten', cantidad: resumen.omitir },
  ]
  const elegidas = filas.filter(
    (fila) =>
      filtro === 'todas' ||
      (filtro === 'advertencias' ? fila.advertencias.length > 0 : fila.accion === filtro),
  )
  return (
    <div className="grid gap-4">
      <div role="group" aria-label="Qué filas se ven" className="flex flex-wrap gap-2">
        {filtros
          .filter(({ cantidad }) => cantidad > 0)
          .map(({ valor, texto, cantidad }) => (
            <Button
              key={valor}
              size="sm"
              variant={filtro === valor ? 'default' : 'outline'}
              aria-pressed={filtro === valor}
              onClick={() => {
                setFiltro(valor)
                setPagina(1)
              }}
            >
              {texto} ({numeros.format(cantidad)})
            </Button>
          ))}
      </div>
      <table className="w-full text-sm">
        <thead className="text-left text-muted-foreground">
          <tr>
            <th className="py-2 pr-3 font-normal">Fila</th>
            <th className="py-2 pr-3 font-normal">Producto</th>
            <th className="hidden py-2 font-normal sm:table-cell">Detalle</th>
          </tr>
        </thead>
        <tbody>
          {elegidas.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA).map((fila) => (
            <tr key={fila.numero} className="border-t align-top">
              <td className="py-3 pr-3 text-muted-foreground tabular-nums">{fila.numero}</td>
              <td className="py-3 pr-3 sm:w-2/5">
                <span className="font-medium wrap-anywhere">{fila.nombre ?? 'Sin nombre'}</span>
                {fila.sku && (
                  <span className="block text-xs wrap-anywhere text-muted-foreground">
                    {fila.sku}
                  </span>
                )}
                <span
                  className={`mt-1 inline-block rounded-full px-2 py-0.5 text-xs ${ACCIONES_FILA[fila.accion].estilo}`}
                >
                  {ACCIONES_FILA[fila.accion].nombre}
                </span>
                <div className="mt-2 sm:hidden">
                  <Detalle fila={fila} />
                </div>
              </td>
              <td className="hidden py-3 sm:table-cell">
                <Detalle fila={fila} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Paginas
        lista={{
          pagina,
          paginas: Math.ceil(elegidas.length / POR_PAGINA),
          total: elegidas.length,
        }}
        uno="fila"
        varios="filas"
        onIr={setPagina}
      />
    </div>
  )
}

function VistaPrevia({
  revision,
  importando,
  error,
  onImportar,
}: {
  revision: Revision
  importando: boolean
  error: unknown
  onImportar: () => void
}) {
  const { resumen, avisos, categoriasNuevas, marcasNuevas, sucursal, rechazadas } = revision
  const importables = resumen.crear + resumen.actualizar
  const nuevas = [
    { titulo: 'Categorías que se crean', nombres: categoriasNuevas },
    { titulo: 'Marcas que se crean', nombres: marcasNuevas },
  ].filter(({ nombres }) => nombres.length)
  return (
    <Card>
      <CardHeader>
        <CardTitle>3. Revisá y confirmá</CardTitle>
        <CardDescription>Todavía no guardamos nada.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <p role="status">
          {importables === 0
            ? 'No hay ninguna fila para importar.'
            : [
                resumen.crear && cuantos(resumen.crear, 'producto nuevo', 'productos nuevos'),
                resumen.actualizar &&
                  cuantos(resumen.actualizar, 'producto se actualiza', 'productos se actualizan'),
                resumen.conStock &&
                  `${numeros.format(resumen.conStock)} con stock inicial en ${sucursal}`,
              ]
                .filter(Boolean)
                .join(' · ') + '.'}
          {resumen.rechazar > 0 &&
            ` ${cuantos(resumen.rechazar, 'fila tiene errores y no se importa', 'filas tienen errores y no se importan')}.`}
        </p>
        {avisos.length > 0 && (
          <ul className="grid gap-1 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
            {avisos.map((aviso) => (
              <li key={aviso} className="wrap-anywhere">
                {aviso}
              </li>
            ))}
          </ul>
        )}
        {nuevas.map(({ titulo, nombres }) => (
          <p key={titulo} className="text-sm wrap-anywhere">
            <span className="text-muted-foreground">
              {titulo} ({nombres.length}):
            </span>{' '}
            {nombres.slice(0, 15).join(', ')}
            {nombres.length > 15 && ` y ${nombres.length - 15} más`}
          </p>
        ))}
        {error !== null && (
          <AvisoError
            error={error}
            generico="No pudimos importar los productos. Probá de nuevo en unos minutos."
          />
        )}
        <div className="flex flex-wrap gap-2">
          {importables > 0 && (
            <Button disabled={importando} onClick={onImportar}>
              {importando
                ? 'Importando…'
                : `Importar ${cuantos(importables, 'producto', 'productos')}`}
            </Button>
          )}
          {rechazadas && <BotonRechazadas rechazadas={rechazadas} cuantas={resumen.rechazar} />}
        </div>
        <Filas revision={revision} />
      </CardContent>
    </Card>
  )
}

function Resultado({
  resultado: { resumen, sucursal, rechazadas },
  onOtro,
}: {
  resultado: ResultadoImportacion
  onOtro: () => void
}) {
  const lineas = [
    resumen.crear && `Creamos ${cuantos(resumen.crear, 'producto', 'productos')}.`,
    resumen.actualizar && `Actualizamos ${cuantos(resumen.actualizar, 'producto', 'productos')}.`,
    resumen.conStock &&
      `Cargamos el stock inicial de ${cuantos(resumen.conStock, 'producto', 'productos')} en ${sucursal}.`,
    resumen.igual &&
      `${cuantos(resumen.igual, 'producto ya estaba igual', 'productos ya estaban iguales')}.`,
    resumen.omitir &&
      `Omitimos ${cuantos(resumen.omitir, 'producto que ya existía', 'productos que ya existían')}.`,
  ].filter(Boolean)
  return (
    <Card>
      <CardHeader>
        <CardTitle>Listo, importamos tus productos</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        <ul role="status" className="grid gap-1">
          {lineas.map((linea) => (
            <li key={String(linea)}>{linea}</li>
          ))}
        </ul>
        {rechazadas && (
          <div className="grid justify-items-start gap-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
            <p>
              {cuantos(resumen.rechazar, 'fila quedó', 'filas quedaron')} sin importar. Descargalas
              con el motivo de cada una, corregilas y volvé a subir ese archivo.
            </p>
            <BotonRechazadas rechazadas={rechazadas} cuantas={resumen.rechazar} />
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button asChild>
            <Link to="/productos">Ver los productos</Link>
          </Button>
          <Button variant="outline" onClick={onOtro}>
            Importar otro archivo
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

// Carga del catálogo desde una planilla (HU-02-15). El archivo se revisa al elegirlo y no
// se guarda nada hasta confirmar.
export function ImportarProductosPage() {
  const { puede } = usePermisos()
  const cargaStock = puede('stock.ajustar')
  const activa = useSucursalActiva(cargaStock)
  const sucursales = activa.data?.disponibles.filter((s) => !s.soloConsulta) ?? []
  // La de la barra superior o la única que hay.
  const habitual =
    sucursales.length === 1
      ? sucursales[0].id
      : (sucursales.find((s) => s.id === activa.data?.sucursal?.id)?.id ?? '')

  const [archivo, setArchivo] = useState<File | null>(null)
  const [cambios, setCambios] = useState<Partial<OpcionesImportacion>>({})
  const opciones: OpcionesImportacion = { existentes: 'omitir', sucursalId: habitual, ...cambios }
  const revisar = useRevisarImportacion()
  const importar = useImportar()
  const ocupado = revisar.isPending || importar.isPending

  // Con otro archivo u otra opción cambia lo que se haría con cada fila.
  const revisarCon = (elegido: File, nuevas: OpcionesImportacion) => {
    importar.reset()
    // Queda fijo lo que se revisó, aunque cambie la sucursal de la barra superior.
    setCambios(nuevas)
    revisar.mutate({ archivo: elegido, opciones: nuevas })
  }
  const empezarDeNuevo = () => {
    setArchivo(null)
    setCambios({})
    revisar.reset()
    importar.reset()
  }
  const confirmar = () => {
    if (!archivo || !revisar.data) return
    importar.mutate(
      { archivo, opciones, huella: revisar.data.huella },
      {
        onSuccess: () => window.scrollTo({ top: 0 }),
        onError: (error) => {
          // Se vuelve a mostrar cómo queda; el aviso sigue a la vista.
          if (cambioDesdeLaRevision(error)) revisar.mutate({ archivo, opciones })
        },
      },
    )
  }
  const importables = revisar.data
    ? revisar.data.resumen.crear + revisar.data.resumen.actualizar
    : 0

  return (
    <div className="mx-auto grid max-w-4xl gap-6 p-6">
      {importables > 0 && !importar.isSuccess && <SinGuardar que="una importación" />}
      <div>
        <Link
          to="/productos"
          className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden /> Productos
        </Link>
        <h1 className="text-xl font-medium">Importar productos</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Cargá tu catálogo desde una planilla de Excel, sin hacerlo uno por uno.
        </p>
      </div>
      {importar.isSuccess ? (
        <Resultado resultado={importar.data} onOtro={empezarDeNuevo} />
      ) : (
        <>
          <Plantilla />
          <Card>
            <CardHeader>
              <CardTitle>2. Subí el archivo</CardTitle>
              <CardDescription>
                Antes de importar vas a ver qué se hace con cada fila.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-5">
              <Opciones
                opciones={opciones}
                sucursales={sucursales}
                deshabilitadas={ocupado}
                onCambiar={(cambio) => {
                  const nuevas = { ...opciones, ...cambio }
                  if (archivo) revisarCon(archivo, nuevas)
                  else setCambios({ ...cambios, ...cambio })
                }}
              />
              <ElegirArchivo
                nombre={archivo?.name}
                // Hasta saber en qué sucursal va el stock.
                deshabilitado={ocupado || (cargaStock && activa.isPending)}
                onElegir={(elegido) => {
                  setArchivo(elegido)
                  revisarCon(elegido, opciones)
                }}
              />
              {revisar.isPending && <p role="status">Revisando el archivo…</p>}
              {revisar.isError && (
                <AvisoError
                  error={revisar.error}
                  generico="No pudimos revisar el archivo. Probá de nuevo en unos minutos."
                />
              )}
            </CardContent>
          </Card>
          {revisar.data && (
            <VistaPrevia
              // Con otra revisión se vuelve a la primera página.
              key={revisar.data.huella}
              revision={revisar.data}
              importando={importar.isPending}
              error={importar.error}
              onImportar={confirmar}
            />
          )}
        </>
      )}
    </div>
  )
}
