import { Search } from 'lucide-react'
import { Dialog } from 'radix-ui'
import { type ReactNode, useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ImagenProducto } from '@/components/ImagenProducto'
import { Button } from '@/components/ui/button'
import {
  MAXIMO_BUSQUEDA,
  MINIMO_BUSQUEDA,
  PERMISOS_BUSCADOR,
  type ResultadosBusqueda,
  useBusquedaGlobal,
} from '@/lib/buscador'
import { mensajeDeError, usePermisos } from '@/lib/permisos'
import { cn } from '@/lib/utils'

const ATAJO = /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘ K' : 'Ctrl K'

type Opcion = { clave: string; ruta: string; contenido: ReactNode }
type Grupo = { titulo: string; opciones: Opcion[] }

// Un grupo por tipo, solo si encontró algo. Al sumar un módulo, agregá el suyo.
function agrupar({ productos }: ResultadosBusqueda, buscar: string): Grupo[] {
  const grupos: Grupo[] = []
  if (productos?.resultados.length) {
    const opciones = productos.resultados.map((producto) => ({
      clave: producto.id,
      ruta: `/productos/${producto.id}`,
      contenido: (
        <>
          <ImagenProducto producto={producto} tamano="miniatura" className="size-9" />
          <span className="grid min-w-0">
            <span className="truncate font-medium">
              {producto.nombre}
              {producto.variante && ` (${producto.variante})`}
            </span>
            <span className="truncate text-xs text-muted-foreground">{producto.sku}</span>
          </span>
        </>
      ),
    }))
    if (productos.hayMas) {
      opciones.push({
        clave: 'mas-productos',
        ruta: `/productos?${new URLSearchParams({ buscar })}`,
        contenido: <span className="py-1 text-muted-foreground">Ver más en Productos</span>,
      })
    }
    grupos.push({ titulo: 'Productos', opciones })
  }
  return grupos
}

function Contenido({ onCerrar }: { onCerrar: () => void }) {
  const id = useId()
  const navigate = useNavigate()
  const lista = useRef<HTMLDivElement>(null)
  const [texto, setTexto] = useState('')
  // Lo que se pidió: se busca al dejar de escribir o con Enter.
  const [buscado, setBuscado] = useState('')
  const [elegida, setElegida] = useState(0)
  // Se apretó Enter antes de ver los resultados, como hace un lector de códigos.
  const abrirAlLlegar = useRef(false)

  const limpio = texto.trim()
  const alcanza = limpio.length >= MINIMO_BUSQUEDA
  const { data, error, isPlaceholderData, refetch } = useBusquedaGlobal(buscado)
  // Lo que se ve es de lo que está escrito, no de lo anterior.
  const alDia = alcanza && limpio === buscado && !!data && !isPlaceholderData
  const falla = alcanza && limpio === buscado && error
  const grupos = alcanza && data && !falla ? agrupar(data, buscado) : []
  const opciones = grupos.flatMap((grupo) => grupo.opciones)

  useEffect(() => {
    const espera = setTimeout(() => setBuscado(limpio), 200)
    return () => clearTimeout(espera)
  }, [limpio])

  const abrir = ({ ruta }: Opcion) => {
    onCerrar()
    void navigate(ruta)
  }
  const alLlegar = useEffectEvent(() => {
    if (!abrirAlLlegar.current) return
    abrirAlLlegar.current = false
    // Con varios, elige la persona.
    if (opciones.length === 1) abrir(opciones[0])
  })
  useEffect(() => {
    if (alDia) alLlegar()
  }, [alDia])

  const elegir = (posicion: number) => {
    setElegida(posicion)
    lista.current?.querySelectorAll('[role=option]')[posicion]?.scrollIntoView({ block: 'nearest' })
  }
  const idDe = (posicion: number) => `${id}-${posicion}`

  const alApretar = (e: React.KeyboardEvent) => {
    // Enter y las flechas también confirman lo que se está componiendo (tildes, IME).
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Enter') {
      e.preventDefault()
      if (!alcanza) return
      if (alDia) {
        if (opciones[elegida]) abrir(opciones[elegida])
        return
      }
      setBuscado(limpio)
      abrirAlLlegar.current = true
      if (falla) void refetch()
    } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && opciones.length) {
      e.preventDefault()
      const paso = e.key === 'ArrowDown' ? 1 : -1
      elegir((elegida + paso + opciones.length) % opciones.length)
    }
  }

  let estado: string | null = null
  if (!alcanza) estado = `Escribí al menos ${MINIMO_BUSQUEDA} caracteres.`
  else if (falla) {
    estado = mensajeDeError(falla, 'No pudimos buscar. Probá de nuevo en unos minutos.')
  } else if (alDia && !opciones.length) estado = `No encontramos nada para “${limpio}”.`
  else if (!opciones.length) estado = 'Buscando…'

  return (
    <>
      <div className="flex items-center gap-2 border-b px-4">
        <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <input
          type="text"
          inputMode="search"
          enterKeyHint="search"
          role="combobox"
          aria-label="Buscar"
          aria-autocomplete="list"
          aria-expanded={opciones.length > 0}
          aria-controls={`${id}-lista`}
          aria-activedescendant={opciones.length ? idDe(elegida) : undefined}
          autoComplete="off"
          spellCheck={false}
          maxLength={MAXIMO_BUSQUEDA}
          placeholder="Nombre, SKU o código de barras"
          // 16 px en el celular: con menos, iPhone agranda la pantalla.
          className="h-12 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground sm:text-sm"
          value={texto}
          onChange={(e) => {
            setTexto(e.target.value)
            setElegida(0)
            abrirAlLlegar.current = false
          }}
          onKeyDown={alApretar}
        />
        <Dialog.Close asChild>
          <Button variant="ghost" size="sm">
            Cerrar
          </Button>
        </Dialog.Close>
      </div>
      <p
        role="status"
        className={cn('text-sm text-muted-foreground wrap-anywhere', estado && 'p-4')}
      >
        {estado}
      </p>
      <div
        ref={lista}
        id={`${id}-lista`}
        role="listbox"
        aria-label="Resultados"
        className={cn('overflow-y-auto', opciones.length > 0 && 'p-2')}
      >
        {grupos.map((grupo) => (
          <div key={grupo.titulo} role="group" aria-label={grupo.titulo}>
            <p className="px-2 py-1.5 text-xs font-medium text-muted-foreground" aria-hidden>
              {grupo.titulo}
            </p>
            {grupo.opciones.map((opcion) => {
              const esta = opciones.indexOf(opcion)
              return (
                <Link
                  key={opcion.clave}
                  id={idDe(esta)}
                  to={opcion.ruta}
                  role="option"
                  aria-selected={esta === elegida}
                  // Se recorren con las flechas, sin salir del campo.
                  tabIndex={-1}
                  onMouseMove={() => setElegida(esta)}
                  onClick={onCerrar}
                  className="flex items-center gap-3 rounded-md px-2 py-1.5 text-sm outline-none aria-selected:bg-muted"
                >
                  {opcion.contenido}
                </Link>
              )
            })}
          </div>
        ))}
      </div>
    </>
  )
}

// Se abre desde la barra superior o con Ctrl + K, en cualquier pantalla (HU-01-28).
export function BuscadorGlobal() {
  const { permisos } = usePermisos().data ?? {}
  const puedeBuscar = PERMISOS_BUSCADOR.some((permiso) => permisos?.includes(permiso))
  const [abierto, setAbierto] = useState(false)
  // Donde se estaba escribiendo, para volver ahí al cerrar.
  const anterior = useRef<Element | null>(null)

  const cambiar = (abrir: boolean) => {
    if (abrir) anterior.current = document.activeElement
    setAbierto(abrir)
  }
  const conAtajo = useEffectEvent((e: KeyboardEvent) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'k') return
    if (!puedeBuscar) return
    // En algunos navegadores lleva a la barra de direcciones.
    e.preventDefault()
    if (!e.repeat) cambiar(!abierto)
  })
  useEffect(() => {
    const alApretar = (e: KeyboardEvent) => conAtajo(e)
    window.addEventListener('keydown', alApretar)
    return () => window.removeEventListener('keydown', alApretar)
  }, [])

  if (!puedeBuscar) return null
  return (
    <Dialog.Root open={abierto} onOpenChange={cambiar}>
      <Dialog.Trigger asChild>
        <Button
          variant="outline"
          className="shrink-0 text-muted-foreground max-lg:size-8 max-lg:border-transparent max-lg:bg-transparent max-lg:px-0 max-lg:text-foreground lg:w-56 lg:justify-start"
          aria-label="Buscar"
          aria-keyshortcuts="Control+K Meta+K"
          title={`Buscar (${ATAJO})`}
        >
          <Search />
          <span className="hidden flex-1 text-left font-normal lg:inline">Buscar</span>
          <kbd className="hidden font-sans text-xs lg:inline">{ATAJO}</kbd>
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <Dialog.Content
          aria-describedby={undefined}
          onCloseAutoFocus={(e) => {
            e.preventDefault()
            if (anterior.current instanceof HTMLElement) anterior.current.focus()
          }}
          className="fixed top-[10vh] left-1/2 z-50 flex max-h-[min(32rem,80vh)] w-[calc(100vw-1rem)] max-w-xl -translate-x-1/2 flex-col overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-lg outline-none max-sm:top-2"
        >
          <Dialog.Title className="sr-only">Buscar en StockAI</Dialog.Title>
          <Contenido onCerrar={() => setAbierto(false)} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
