import { ArrowLeft, Barcode, X } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { AgregarProductos } from '@/components/AgregarProductos'
import { AvisoError, MensajeCampo } from '@/components/AvisosFormulario'
import { Escaner } from '@/components/Escaner'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useCodigos } from '@/lib/escaneo'
import { ESTILO_SELECT } from '@/lib/estilos'
import {
  buscarParaEtiquetar,
  type Formato,
  FORMATOS,
  formatosDe,
  MAXIMO_ETIQUETAS,
  MAXIMO_PRODUCTOS,
  type Papel,
  type ProductoAEtiquetar,
  productosRechazados,
  useGenerarCodigos,
  useImprimirEtiquetas,
  useProductoElegido,
  useProductosAEtiquetar,
} from '@/lib/etiquetas'
import { usePermisos } from '@/lib/permisos'
import { useFormato } from '@/lib/preferencias'
import { leerId, UNIDADES } from '@/lib/productos'
import { conVariante } from '@/lib/stock'

const PAPELES: { valor: Papel; nombre: string }[] = [
  { valor: 'A4', nombre: 'Hoja A4' },
  { valor: 'ROLLO', nombre: 'Rollo de etiquetas' },
]

const numeros = new Intl.NumberFormat('es-AR')

const cuantas = (cantidad: number, una: string, varias: string) =>
  `${numeros.format(cantidad)} ${cantidad === 1 ? una : varias}`

// Un producto de la lista, con la cantidad de etiquetas como se escribe.
type Linea = { producto: ProductoAEtiquetar; texto: string }

const aLinea = (producto: ProductoAEtiquetar): Linea => ({ producto, texto: '1' })

// null = no es válida.
const leerEtiquetas = (texto: string) =>
  /^[1-9]\d{0,5}$/.test(texto.trim()) ? Number(texto) : null

// Al volver a agregarlo suma una etiqueta, y quedan el precio y el código de ahora.
const sumar = (lineas: Linea[], producto: ProductoAEtiquetar) =>
  lineas.some((l) => l.producto.id === producto.id)
    ? lineas.map((linea) =>
        linea.producto.id === producto.id
          ? { producto, texto: String((leerEtiquetas(linea.texto) ?? 0) + 1) }
          : linea,
      )
    : [aLinea(producto), ...lineas]

function Fila({
  linea: { producto, texto },
  ocupado,
  onEscribir,
  onGenerar,
  onQuitar,
  onListo,
}: {
  linea: Linea
  ocupado: boolean
  onEscribir: (texto: string) => void
  // undefined = no puede editar productos.
  onGenerar?: () => void
  onQuitar: () => void
  onListo: () => void
}) {
  const formato = useFormato()
  const { codigo, precioVenta, sku, unidadMedida } = producto
  const nombre = conVariante(producto)
  const precio =
    formato.importe(precioVenta) +
    (unidadMedida === 'UNIDAD' ? '' : ` por ${UNIDADES[unidadMedida].por}`)
  const conCodigo = codigo ?? (
    <span className="grid justify-items-start gap-1">
      <span className="text-amber-900">Sin código</span>
      {onGenerar && (
        <Button
          size="xs"
          variant="outline"
          disabled={ocupado}
          aria-label={`Generar un código para ${nombre}`}
          onClick={onGenerar}
        >
          Generar
        </Button>
      )}
    </span>
  )
  return (
    <tr className="border-t align-top">
      <td className="py-3 pr-4 wrap-anywhere">
        <span className="font-medium">{nombre}</span>
        <span className="block text-xs text-muted-foreground">
          {sku}
          <span className="sm:hidden"> · {precio}</span>
        </span>
        <div className="mt-1 text-xs sm:hidden">{conCodigo}</div>
      </td>
      <td className="hidden py-3 pr-4 text-right tabular-nums sm:table-cell">{precio}</td>
      <td className="hidden py-3 pr-4 wrap-anywhere tabular-nums sm:table-cell">{conCodigo}</td>
      <td className="w-24 py-2 pr-2">
        <Input
          className="w-20"
          inputMode="numeric"
          autoComplete="off"
          disabled={ocupado}
          aria-label={`Etiquetas de ${nombre}`}
          aria-invalid={leerEtiquetas(texto) === null}
          value={texto}
          onChange={(e) => onEscribir(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onListo()
          }}
        />
        <MensajeCampo error={leerEtiquetas(texto) === null ? 'Un entero, desde 1' : undefined} />
      </td>
      <td className="py-3 text-right">
        <Button
          size="icon-xs"
          variant="ghost"
          disabled={ocupado}
          title="Quitar"
          aria-label={`Quitar ${nombre}`}
          onClick={onQuitar}
        >
          <X aria-hidden />
        </Button>
      </td>
    </tr>
  )
}

function ElegirFormato({
  formato,
  ocupado,
  onElegir,
}: {
  formato: Formato
  ocupado: boolean
  onElegir: (formato: Formato) => void
}) {
  const id = useId()
  const elegido: Papel = FORMATOS[formato].porHoja ? 'A4' : 'ROLLO'
  return (
    <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
      <fieldset className="flex flex-wrap gap-x-4 gap-y-1" disabled={ocupado}>
        <legend className="mb-2 text-sm font-medium">En qué vas a imprimir</legend>
        {PAPELES.map(({ valor, nombre }) => (
          <label key={valor} className="flex h-8 items-center gap-2 text-sm">
            <input
              type="radio"
              name={`${id}-papel`}
              checked={elegido === valor}
              onChange={() => onElegir(valor === 'A4' ? 'A4_70X37' : 'ROLLO_50X25')}
            />
            {nombre}
          </label>
        ))}
      </fieldset>
      <div className="grid gap-2">
        <Label htmlFor={`${id}-tamano`}>Tamaño de la etiqueta</Label>
        <select
          id={`${id}-tamano`}
          className={ESTILO_SELECT}
          disabled={ocupado}
          value={formato}
          onChange={(e) => onElegir(e.target.value as Formato)}
        >
          {formatosDe(elegido).map((opcion) => (
            <option key={opcion} value={opcion}>
              {FORMATOS[opcion].nombre}
            </option>
          ))}
        </select>
      </div>
    </div>
  )
}

function Etiquetas({ iniciales }: { iniciales: ProductoAEtiquetar[] }) {
  const { puede } = usePermisos()
  const puedeEditar = puede('productos.editar')
  const campo = useRef<HTMLInputElement>(null)
  const [lineas, setLineas] = useState(() => iniciales.map(aLinea))
  const [buscar, setBuscar] = useState('')
  const [formato, setFormato] = useState<Formato>('A4_70X37')
  const encontrados = useProductosAEtiquetar(buscar)
  const generar = useGenerarCodigos()
  const imprimir = useImprimirEtiquetas()
  const ocupado = generar.isPending || imprimir.isPending

  const cambiar = (como: (antes: Linea[]) => Linea[]) => {
    generar.reset()
    imprimir.reset()
    setLineas(como)
  }
  const agregar = (producto: ProductoAEtiquetar) => cambiar((antes) => sumar(antes, producto))
  const { escanear, buscando, rechazados, descartar } = useCodigos(buscarParaEtiquetar, agregar)
  // Los que ya no se venden se quitan; a los demás les puede faltar el código.
  const alRechazar = (error: unknown) => {
    const rechazo = productosRechazados(error)
    if (!rechazo) return
    const { codigo, productoIds } = rechazo
    if (codigo === 'PRODUCTOS_NO_DISPONIBLES') {
      setLineas((antes) => antes.filter((l) => !productoIds.includes(l.producto.id)))
    }
    if (codigo === 'PRODUCTOS_SIN_CODIGO') {
      setLineas((antes) =>
        antes.map(({ producto, texto }) => ({
          producto: productoIds.includes(producto.id) ? { ...producto, codigo: null } : producto,
          texto,
        })),
      )
    }
  }
  const generarA = (productoIds: string[]) => {
    imprimir.reset()
    generar.mutate(productoIds, {
      onSuccess: (productos) => {
        const porId = new Map(productos.map((p) => [p.id, p]))
        setLineas((antes) =>
          antes.map((l) => ({ ...l, producto: porId.get(l.producto.id) ?? l.producto })),
        )
      },
      onError: alRechazar,
    })
  }

  const sinCodigo = lineas.filter((l) => !l.producto.codigo).map((l) => l.producto.id)
  const cantidades = lineas.map((l) => leerEtiquetas(l.texto))
  const conError = cantidades.includes(null)
  const total = cantidades.reduce<number>((suma, cantidad) => suma + (cantidad ?? 0), 0)
  const { porHoja } = FORMATOS[formato]
  const error = imprimir.error ?? generar.error

  return (
    <Card>
      <CardContent className="grid gap-5">
        <Escaner
          campo={campo}
          guardando={ocupado}
          rechazados={rechazados}
          onEscanear={(codigo) => void escanear(codigo)}
          onDescartar={descartar}
        />
        <AgregarProductos
          buscar={buscar}
          onBuscar={setBuscar}
          resultado={encontrados}
          detalle={({ id, sku, codigo }) =>
            [
              sku,
              codigo ?? 'Sin código',
              lineas.some((l) => l.producto.id === id) && 'Ya está en la lista',
            ]
              .filter(Boolean)
              .join(' · ')
          }
          deshabilitado={ocupado}
          onAgregar={agregar}
        />
        {!lineas.length && (
          <p className="text-sm text-muted-foreground">
            Cada vez que agregás un producto suma una etiqueta. También podés escribir la cantidad.
          </p>
        )}
        {lineas.length > 0 && (
          <>
            <table className="w-full text-sm">
              <thead className="text-left align-bottom text-muted-foreground">
                <tr>
                  <th className="py-2 font-normal">Producto</th>
                  <th className="hidden py-2 pr-4 text-right font-normal sm:table-cell">Precio</th>
                  <th className="hidden py-2 pr-4 font-normal sm:table-cell">Código</th>
                  <th className="py-2 font-normal">Etiquetas</th>
                  <th>
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {lineas.map((linea) => {
                  const { id } = linea.producto
                  return (
                    <Fila
                      key={id}
                      linea={linea}
                      ocupado={ocupado}
                      onEscribir={(texto) =>
                        cambiar((antes) =>
                          antes.map((l) => (l.producto.id === id ? { ...l, texto } : l)),
                        )
                      }
                      onGenerar={puedeEditar ? () => generarA([id]) : undefined}
                      onQuitar={() => {
                        cambiar((antes) => antes.filter((l) => l.producto.id !== id))
                        campo.current?.focus()
                      }}
                      onListo={() => campo.current?.focus()}
                    />
                  )
                })}
              </tbody>
            </table>
            {sinCodigo.length > 0 && (
              <div
                role="status"
                className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900"
              >
                <p className="min-w-48 flex-1">
                  {cuantas(sinCodigo.length, 'producto no tiene', 'productos no tienen')} un código
                  de barras para imprimir.{' '}
                  {puedeEditar
                    ? 'Podés generar uno interno, que no se repite en tu empresa.'
                    : 'Pedile a quien edita los productos que lo genere, o quitalos de la lista.'}
                </p>
                {puedeEditar && (
                  <Button
                    size="sm"
                    disabled={ocupado || sinCodigo.length > MAXIMO_PRODUCTOS}
                    onClick={() => generarA(sinCodigo)}
                  >
                    <Barcode aria-hidden />
                    {generar.isPending
                      ? 'Generando…'
                      : sinCodigo.length === 1
                        ? 'Generar código'
                        : 'Generar todos'}
                  </Button>
                )}
              </div>
            )}
            <ElegirFormato
              formato={formato}
              ocupado={ocupado}
              onElegir={(elegido) => {
                imprimir.reset()
                setFormato(elegido)
              }}
            />
            <p className="text-sm text-muted-foreground">
              {cuantas(total, 'etiqueta', 'etiquetas')}
              {porHoja !== null &&
                total > 0 &&
                ` en ${cuantas(Math.ceil(total / porHoja), 'hoja', 'hojas')}`}
              . Imprimí el PDF al 100 %, sin ajustar a la página, para que las etiquetas queden en
              su lugar.
            </p>
            {lineas.length > MAXIMO_PRODUCTOS && (
              <p role="alert" className="text-sm text-destructive">
                Podés elegir hasta {MAXIMO_PRODUCTOS} productos: quitá algunos.
              </p>
            )}
            {total > MAXIMO_ETIQUETAS && (
              <p role="alert" className="text-sm text-destructive">
                Podés imprimir hasta {numeros.format(MAXIMO_ETIQUETAS)} etiquetas a la vez: hacelo
                en partes.
              </p>
            )}
          </>
        )}
        {error && (
          <AvisoError
            error={error}
            generico={
              imprimir.isError
                ? 'No pudimos armar el PDF. Probá de nuevo en unos minutos.'
                : 'No pudimos generar los códigos. Probá de nuevo en unos minutos.'
            }
          />
        )}
        {imprimir.isSuccess && (
          <p role="status" className="text-sm">
            Listo, descargamos las etiquetas en etiquetas.pdf.
          </p>
        )}
        {lineas.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={
                ocupado ||
                buscando ||
                conError ||
                sinCodigo.length > 0 ||
                lineas.length > MAXIMO_PRODUCTOS ||
                total > MAXIMO_ETIQUETAS
              }
              onClick={() =>
                imprimir.mutate(
                  {
                    formato,
                    productos: lineas.map(({ producto }, i) => ({
                      productoId: producto.id,
                      cantidad: cantidades[i] ?? 0,
                    })),
                  },
                  { onError: alRechazar },
                )
              }
            >
              {imprimir.isPending ? 'Armando el PDF…' : 'Descargar PDF'}
            </Button>
            <Button
              variant="ghost"
              disabled={ocupado}
              onClick={() => {
                cambiar(() => [])
                campo.current?.focus()
              }}
            >
              Vaciar lista
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

// Etiquetas con el nombre, el precio y el código de barras (HU-02-22).
export function EtiquetasPage() {
  const [params] = useSearchParams()
  const producto = leerId(params, 'producto')
  const elegido = useProductoElegido(producto)

  return (
    <div className="mx-auto grid max-w-4xl gap-6 p-6">
      <div>
        <Link
          to={producto ? `/productos/${producto}` : '/productos'}
          className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden />{' '}
          {producto ? 'Volver al producto' : 'Productos'}
        </Link>
        <h1 className="text-xl font-medium">Imprimir etiquetas</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Con el nombre, el precio y el código de barras de cada producto.
        </p>
      </div>
      {producto && elegido.isPending ? (
        <p>Cargando…</p>
      ) : (
        <>
          {elegido.isError && (
            <AvisoError
              error={elegido.error}
              generico="No pudimos cargar el producto. Buscalo acá abajo."
            />
          )}
          <Etiquetas key={producto} iniciales={elegido.data ?? []} />
        </>
      )}
    </div>
  )
}
