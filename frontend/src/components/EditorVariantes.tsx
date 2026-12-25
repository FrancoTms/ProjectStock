import { Plus, X } from 'lucide-react'
import { type ComponentProps, type KeyboardEvent, useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { MensajeCampo } from '@/components/AvisosFormulario'
import { CodigosBarras } from '@/components/CodigosBarras'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { leerImporte } from '@/lib/importes'
import { usePermisos } from '@/lib/permisos'
import { margenDe, porcentaje } from '@/lib/precios'
import {
  type Atributo,
  ATRIBUTOS_SUGERIDOS,
  atributoVacio,
  type CampoVariante,
  combinacionesDe,
  cuantasCombinaciones,
  datosDe,
  type DatosVariante,
  elegidasDe,
  type ErroresVariantes,
  type FilaVariante,
  MAX_ATRIBUTOS,
  MAX_VARIANTES,
  nombreVariante,
  sumarValores,
  type Variantes,
} from '@/lib/variantes'

type Props = {
  // null = producto simple.
  variantes: Variantes | null
  errores: ErroresVariantes
  // El del producto, para mostrarlo en las que no tienen uno propio.
  precio?: string
  // El del producto, para mostrar el margen de las que tienen un precio propio.
  costo: number | null
  onChange: (variantes: Variantes | null) => void
}

// Talles, colores u otras variantes de un producto (HU-02-17). Sin marcar la casilla,
// el alta es la de siempre.
export function EditorVariantes({ variantes, errores, precio, costo, onChange }: Props) {
  const { data: mios } = usePermisos()
  const contenedor = useMostrarErrores(errores)
  if (!mios) return null
  const incluidas = mios.plan?.funciones.includes('PRODUCTOS_AVANZADOS') ?? false

  return (
    <div ref={contenedor} className="grid gap-4 border-t pt-4">
      <div className="grid gap-1">
        <label className="flex w-fit items-center gap-2 font-medium">
          <input
            type="checkbox"
            checked={!!variantes}
            disabled={!incluidas && !variantes}
            onChange={(e) =>
              onChange(e.target.checked ? { atributos: [atributoVacio()], datos: {} } : null)
            }
          />
          Viene en talles, colores u otras variantes
        </label>
        <p className="text-sm text-muted-foreground">
          {incluidas ? (
            'Cada variante lleva su propio stock, SKU y códigos de barras.'
          ) : (
            <>
              Tu plan{mios.plan ? ` ${mios.plan.nombre}` : ''} no incluye variantes de producto.{' '}
              {mios.rol?.esAdministrador && (
                <Link to="/planes" className="underline">
                  Ver planes
                </Link>
              )}
            </>
          )}
        </p>
      </div>
      {variantes && (
        <>
          <Atributos variantes={variantes} onChange={onChange} />
          <Combinaciones
            variantes={variantes}
            errores={errores}
            precio={precio}
            costo={costo}
            onChange={onChange}
          />
          {errores.general && (
            <p role="alert" className="text-sm text-destructive">
              {errores.general}
            </p>
          )}
        </>
      )}
    </div>
  )
}

type PropsVariantes = { variantes: Variantes; onChange: (variantes: Variantes) => void }

function Atributos({ variantes, onChange }: PropsVariantes) {
  const { atributos } = variantes
  const guardar = (nuevos: Atributo[]) => onChange({ ...variantes, atributos: nuevos })

  return (
    <div className="grid gap-4">
      <datalist id="atributos-sugeridos">
        {ATRIBUTOS_SUGERIDOS.map((nombre) => (
          <option key={nombre} value={nombre} />
        ))}
      </datalist>
      {atributos.map((atributo) => (
        <div key={atributo.id} className="grid items-start gap-3 sm:grid-cols-[10rem_1fr_auto]">
          <div className="grid gap-2">
            <Label htmlFor={`${atributo.id}-nombre`}>Atributo</Label>
            <Input
              id={`${atributo.id}-nombre`}
              list="atributos-sugeridos"
              placeholder="Ej.: Talle"
              autoComplete="off"
              maxLength={30}
              value={atributo.nombre}
              onChange={(e) =>
                guardar(
                  atributos.map((a) =>
                    a.id === atributo.id ? { ...a, nombre: e.target.value } : a,
                  ),
                )
              }
              onKeyDown={sinEnviar}
            />
          </div>
          <Valores
            atributo={atributo}
            onChange={(valores) =>
              guardar(atributos.map((a) => (a.id === atributo.id ? { ...a, valores } : a)))
            }
          />
          {atributos.length > 1 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="w-fit sm:mt-6"
              aria-label={`Quitar el atributo ${atributo.nombre}`}
              onClick={() => guardar(atributos.filter((a) => a.id !== atributo.id))}
            >
              <X aria-hidden /> Quitar
            </Button>
          )}
        </div>
      ))}
      {atributos.length < MAX_ATRIBUTOS && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="w-fit"
          onClick={() => guardar([...atributos, atributoVacio()])}
        >
          <Plus aria-hidden /> Agregar otro atributo
        </Button>
      )}
    </div>
  )
}

// Enter confirma el dato, no guarda el producto.
const sinEnviar = (e: KeyboardEvent) => {
  if (e.key === 'Enter') e.preventDefault()
}

type PropsValores = { atributo: Atributo; onChange: (valores: string[]) => void }

function Valores({ atributo, onChange }: PropsValores) {
  const { id, nombre, valores } = atributo
  const [texto, setTexto] = useState('')
  const sumar = (escrito: string) => {
    setTexto('')
    const nuevos = sumarValores(valores, escrito)
    if (nuevos.length > valores.length) onChange(nuevos)
  }

  return (
    <div className="grid gap-2">
      <Label htmlFor={`${id}-valores`}>Valores</Label>
      <Input
        id={`${id}-valores`}
        placeholder="Ej.: S, M, L"
        autoComplete="off"
        value={texto}
        onChange={(e) => {
          // Lo escrito antes de una coma ya es un valor; lo que sigue se está escribiendo.
          const corte = e.target.value.lastIndexOf(',')
          if (corte < 0) return setTexto(e.target.value)
          sumar(e.target.value.slice(0, corte))
          setTexto(e.target.value.slice(corte + 1).trimStart())
        }}
        onKeyDown={(e) => {
          sinEnviar(e)
          if (e.key === 'Enter') sumar(texto)
        }}
        onBlur={() => sumar(texto)}
      />
      {valores.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5" aria-label={`Valores de ${nombre || 'atributo'}`}>
          {valores.map((valor) => (
            <li
              key={valor}
              className="flex items-center gap-1 rounded-md bg-muted py-0.5 pr-1 pl-2 text-sm"
            >
              {valor}
              <button
                type="button"
                className="rounded-sm p-0.5 text-muted-foreground hover:text-foreground"
                aria-label={`Quitar ${valor}`}
                onClick={() => onChange(valores.filter((v) => v !== valor))}
              >
                <X className="size-3.5" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <MensajeCampo ayuda="Separalos con coma o Enter." />
      )}
    </div>
  )
}

const TITULOS: Record<CampoVariante, string> = {
  precioVenta: 'Precio',
  sku: 'SKU',
  codigosBarras: 'Códigos de barras',
}

const GRILLA = 'sm:grid-cols-[minmax(8rem,1.3fr)_repeat(3,minmax(0,1fr))]'

const FILA_VARIANTE = `grid items-start gap-2 border-b pb-3 last:border-0 last:pb-0 sm:gap-3 sm:border-0 sm:pb-0 ${GRILLA}`

const TitulosVariantes = () => (
  <div aria-hidden className={`hidden gap-3 text-sm text-muted-foreground sm:grid ${GRILLA}`}>
    <span>Variante</span>
    {Object.values(TITULOS).map((titulo) => (
      <span key={titulo}>{titulo}</span>
    ))}
  </div>
)

// En pantallas anchas ya está arriba de la columna.
const ESTILO_TITULO = 'text-sm text-muted-foreground sm:sr-only'

function CamposVariante({
  nombre,
  datos,
  errores,
  precio,
  costo,
  precioFijo = false,
  onCambiar,
}: {
  nombre: string
  datos: FilaVariante
  errores?: Partial<Record<CampoVariante, string>>
  // El del producto.
  precio?: string
  costo: number | null
  precioFijo?: boolean
  onCambiar: (cambio: Partial<FilaVariante>) => void
}) {
  const propio = leerImporte(datos.precioVenta)
  const margen = propio === null ? null : margenDe(propio, costo)
  const titulo = (campo: CampoVariante) => (
    <>
      {TITULOS[campo]}
      <span className="sr-only"> de {nombre}</span>
    </>
  )
  const texto = (
    campo: 'precioVenta' | 'sku',
    { ayuda, ...props }: ComponentProps<'input'> & { ayuda?: string },
  ) => (
    <label className="grid content-start gap-1">
      <span className={ESTILO_TITULO}>{titulo(campo)}</span>
      <Input
        data-variante={campo}
        maxLength={50}
        autoComplete="off"
        value={datos[campo]}
        aria-invalid={!!errores?.[campo]}
        onChange={(e) => onCambiar({ [campo]: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === 'Enter') pasarAlSiguiente(e)
        }}
        {...props}
      />
      <MensajeCampo error={errores?.[campo]} ayuda={ayuda} />
    </label>
  )
  const idCodigos = useId()

  return (
    <>
      {texto('precioVenta', {
        inputMode: 'decimal',
        placeholder: precio ?? 'El del producto',
        readOnly: precioFijo,
        className: precioFijo ? 'bg-muted' : undefined,
        ayuda: margen === null ? undefined : `Margen: ${porcentaje(margen)}`,
      })}
      {texto('sku', { placeholder: 'Automático' })}
      <div className="grid min-w-0 content-start gap-1">
        <label htmlFor={idCodigos} className={ESTILO_TITULO}>
          {titulo('codigosBarras')}
        </label>
        <CodigosBarras
          id={idCodigos}
          data-variante="codigosBarras"
          codigos={datos.codigosBarras}
          error={errores?.codigosBarras}
          de={nombre}
          onCambiar={(codigosBarras) => onCambiar({ codigosBarras })}
          onListo={pasarAlSiguiente}
        />
      </div>
    </>
  )
}

// Con muchas variantes, la que hay que corregir puede haber quedado fuera de la vista.
function useMostrarErrores(errores: ErroresVariantes) {
  const contenedor = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (Object.keys(errores.filas).length) {
      contenedor.current?.querySelector<HTMLInputElement>('[aria-invalid=true]')?.focus()
    } else if (errores.general) {
      contenedor.current?.scrollIntoView({ block: 'center' })
    }
  }, [errores])
  return contenedor
}

// Las variantes de un producto que ya existe (HU-02-04): cambia lo propio de cada una,
// no cuáles son.
export function EdicionVariantes({
  variantes,
  datos,
  errores,
  precio,
  costo,
  precioFijo,
  onChange,
}: {
  variantes: { id: string; variante: string }[]
  // Por id.
  datos: Record<string, FilaVariante>
  errores: ErroresVariantes
  precio?: string
  costo: number | null
  // No tiene permiso para cambiar precios.
  precioFijo: boolean
  onChange: (datos: Record<string, FilaVariante>) => void
}) {
  const contenedor = useMostrarErrores(errores)
  return (
    <div ref={contenedor} className="grid gap-4 border-t pt-4">
      <div className="grid gap-1">
        <p className="font-medium">Variantes</p>
        <p className="text-sm text-muted-foreground">
          Las que no tienen un precio propio siguen el del producto.
        </p>
      </div>
      <TitulosVariantes />
      <ul className="grid gap-3">
        {variantes.map(({ id, variante }) => (
          <li key={id} className={FILA_VARIANTE}>
            <span className="flex min-h-8 min-w-0 items-center text-sm font-medium wrap-anywhere">
              {variante}
            </span>
            <CamposVariante
              nombre={variante}
              datos={datos[id]}
              errores={errores.filas[id]}
              precio={precio}
              costo={costo}
              precioFijo={precioFijo}
              onCambiar={(cambio) => onChange({ ...datos, [id]: { ...datos[id], ...cambio } })}
            />
          </li>
        ))}
      </ul>
    </div>
  )
}

function Combinaciones({
  variantes,
  errores,
  precio,
  costo,
  onChange,
}: PropsVariantes & Pick<Props, 'errores' | 'precio' | 'costo'>) {
  const cuantas = cuantasCombinaciones(variantes)
  if (cuantas > MAX_VARIANTES) {
    return (
      <p className="text-sm text-destructive">
        {`Esos valores arman ${cuantas} variantes y un producto puede tener hasta ${MAX_VARIANTES}. Quitá algunos.`}
      </p>
    )
  }
  const combinaciones = combinacionesDe(variantes)
  if (!combinaciones.length) return null
  const elegidas = elegidasDe(variantes).length

  const guardar = (lista: string[][], cambio: Partial<DatosVariante>) =>
    onChange({
      ...variantes,
      datos: {
        ...variantes.datos,
        ...Object.fromEntries(
          lista.map((valores) => [
            nombreVariante(valores),
            { ...datosDe(variantes, valores), ...cambio },
          ]),
        ),
      },
    })

  return (
    <fieldset className="grid gap-3">
      <legend className="sr-only">Variantes</legend>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm">
          {`${elegidas} de ${combinaciones.length} ${combinaciones.length === 1 ? 'variante elegida' : 'variantes elegidas'}. Desmarcá las que no vendés.`}
        </p>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => guardar(combinaciones, { incluida: elegidas < combinaciones.length })}
        >
          {elegidas < combinaciones.length ? 'Marcar todas' : 'Desmarcar todas'}
        </Button>
      </div>
      <TitulosVariantes />
      <ul className="grid gap-3">
        {combinaciones.map((valores) => {
          const nombre = nombreVariante(valores)
          const datos = datosDe(variantes, valores)
          return (
            <li key={nombre} className={FILA_VARIANTE}>
              <label className="flex min-h-8 items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={datos.incluida}
                  onChange={(e) => guardar([valores], { incluida: e.target.checked })}
                />
                <span className="min-w-0 break-words">{nombre}</span>
              </label>
              {datos.incluida && (
                <CamposVariante
                  nombre={nombre}
                  datos={datos}
                  errores={errores.filas[nombre]}
                  precio={precio}
                  costo={costo}
                  onCambiar={(cambio) => guardar([valores], cambio)}
                />
              )}
            </li>
          )
        })}
      </ul>
    </fieldset>
  )
}

// El lector de códigos termina con Enter: pasa al mismo dato de la variante que sigue,
// así se escanean todas de corrido.
function pasarAlSiguiente(e: KeyboardEvent<HTMLInputElement>) {
  e.preventDefault()
  const { variante } = e.currentTarget.dataset
  const campos = [
    ...(e.currentTarget.form?.querySelectorAll<HTMLInputElement>(`[data-variante="${variante}"]`) ??
      []),
  ]
  campos[campos.indexOf(e.currentTarget) + 1]?.focus()
}
