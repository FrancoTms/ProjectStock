import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { Camara } from '@/components/Camara'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { opcionesDe, useCategorias } from '@/lib/categorias'
import { ESTILO_SELECT } from '@/lib/estilos'
import { useMarcas } from '@/lib/marcas'
import type { OrdenDeStock } from '@/lib/stock'

// Lo que comparten el listado de productos y las pantallas de stock.

// Busca al dejar de escribir o con Enter, que es como termina un lector de códigos.
export function Buscador({
  buscar,
  onBuscar,
  onEnter,
  autoFocus,
  conUbicacion = false,
  conReferencia = false,
}: {
  buscar: string
  onBuscar: (texto: string) => void
  // Si con Enter se hace otra cosa, como abrir el producto que se escaneó. También se
  // puede escanear con la cámara.
  onEnter?: (texto: string) => void
  autoFocus?: boolean
  // También busca por la ubicación en el depósito (HU-02-43).
  conUbicacion?: boolean
  // También busca por para quién es la reserva (HU-02-42).
  conReferencia?: boolean
}) {
  const [texto, setTexto] = useState(buscar)
  const enviado = useRef(buscar)
  const campo = useRef<HTMLInputElement>(null)
  const enviar = () => {
    const limpio = texto.trim()
    if (limpio === enviado.current) return
    enviado.current = limpio
    onBuscar(limpio)
  }
  const [conCamara, setConCamara] = useState(false)
  // Lo que se escaneó, o se escribió y se terminó con Enter.
  const buscarYa = (codigo: string) => {
    // Ya no se busca al dejar de escribir.
    enviado.current = codigo
    onEnter?.(codigo)
  }
  const enviarUltimo = useEffectEvent(enviar)

  useEffect(() => {
    const espera = setTimeout(() => enviarUltimo(), 300)
    return () => clearTimeout(espera)
  }, [texto])
  // Cambió por fuera: "Quitar filtros" o el botón Atrás.
  useEffect(() => {
    if (buscar === enviado.current) return
    enviado.current = buscar
    setTexto(buscar)
  }, [buscar])

  const entrada = (
    <Input
      id="buscar"
      ref={campo}
      autoFocus={autoFocus}
      type="search"
      autoComplete="off"
      maxLength={100}
      placeholder={
        conUbicacion
          ? 'Nombre, SKU, código o ubicación'
          : conReferencia
            ? 'Cliente, producto, SKU o código'
            : 'Nombre, SKU o código de barras'
      }
      value={texto}
      onChange={(e) => setTexto(e.target.value)}
    />
  )

  return (
    <form
      role="search"
      // Con la cámara, en el celular ocupa todo el ancho.
      className={`grid min-w-56 flex-1 gap-2 ${onEnter ? 'max-sm:basis-full' : ''}`}
      onSubmit={(e) => {
        e.preventDefault()
        // Lo que se escanee ahora lo reemplaza.
        campo.current?.select()
        const limpio = texto.trim()
        if (!limpio || !onEnter) return enviar()
        buscarYa(limpio)
      }}
    >
      <Label htmlFor="buscar">Buscar</Label>
      {onEnter ? (
        <Camara
          abierta={conCamara}
          onAbrir={setConCamara}
          onLeido={(codigo) => {
            setTexto(codigo)
            buscarYa(codigo)
          }}
        >
          {entrada}
        </Camara>
      ) : (
        entrada
      )}
    </form>
  )
}

export function FiltroLista({
  id,
  titulo,
  todas = 'Todas',
  elegida,
  opciones,
  onElegir,
}: {
  id: string
  titulo: string
  todas?: string
  // El id; "" = todas.
  elegida: string
  // undefined = todavía no se cargaron.
  opciones?: { id: string; texto: string }[]
  onElegir: (id: string) => void
}) {
  if (!opciones?.length && !elegida) return null
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{titulo}</Label>
      <select
        id={id}
        className={`${ESTILO_SELECT} max-w-56`}
        value={elegida}
        onChange={(e) => onElegir(e.target.value)}
      >
        <option value="">{todas}</option>
        {/* La dirección puede traer una que ya se eliminó. */}
        {elegida && !opciones?.some((opcion) => opcion.id === elegida) && (
          <option value={elegida}>{opciones ? 'Ya no existe' : 'Cargando…'}</option>
        )}
        {opciones?.map(({ id, texto }) => (
          <option key={id} value={id}>
            {texto}
          </option>
        ))}
      </select>
    </div>
  )
}

// Por ubicación, para recorrer el depósito en orden (HU-02-43).
export function OrdenarPor({
  orden,
  onElegir,
}: {
  orden: OrdenDeStock
  onElegir: (orden: OrdenDeStock) => void
}) {
  return (
    <FiltroLista
      id="orden"
      titulo="Ordenar por"
      todas="Nombre"
      elegida={orden}
      opciones={[{ id: 'ubicacion', texto: 'Ubicación' }]}
      onElegir={(elegido) => onElegir(elegido as OrdenDeStock)}
    />
  )
}

export function FiltroCategoria({
  categoria,
  onElegir,
}: {
  categoria: string
  onElegir: (categoria: string) => void
}) {
  const { data } = useCategorias()
  return (
    <FiltroLista
      id="categoria"
      titulo="Categoría"
      elegida={categoria}
      opciones={data && opcionesDe(data)}
      onElegir={onElegir}
    />
  )
}

// HU-02-07.
export function FiltroMarca({
  marca,
  onElegir,
}: {
  marca: string
  onElegir: (marca: string) => void
}) {
  const { data } = useMarcas()
  return (
    <FiltroLista
      id="marca"
      titulo="Marca"
      elegida={marca}
      opciones={data?.map(({ id, nombre }) => ({ id, texto: nombre }))}
      onElegir={onElegir}
    />
  )
}

// Los días van sin hora: "2027-01-31". Vacío = sin límite.
export function RangoFechas({
  desde,
  hasta,
  onCambiar,
}: {
  desde: string
  hasta: string
  onCambiar: (cambio: { desde: string } | { hasta: string }) => void
}) {
  return (
    <>
      <div className="grid gap-2">
        <Label htmlFor="desde">Desde</Label>
        <Input
          id="desde"
          type="date"
          max={hasta || undefined}
          value={desde}
          onChange={(e) => onCambiar({ desde: e.target.value })}
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="hasta">Hasta</Label>
        <Input
          id="hasta"
          type="date"
          min={desde || undefined}
          value={hasta}
          onChange={(e) => onCambiar({ hasta: e.target.value })}
        />
      </div>
    </>
  )
}

export function Paginas({
  lista: { pagina, paginas, total },
  uno = 'producto',
  varios = 'productos',
  onIr,
}: {
  lista: { pagina: number; paginas: number; total: number }
  // Cómo se llama lo que se lista.
  uno?: string
  varios?: string
  onIr: (pagina: number) => void
}) {
  const ir = (nueva: number) => {
    onIr(nueva)
    window.scrollTo({ top: 0 })
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
      <p role="status" className="text-muted-foreground">
        {total} {total === 1 ? uno : varios}
        {paginas > 1 && ` · Página ${pagina} de ${paginas}`}
      </p>
      {paginas > 1 && (
        <nav aria-label="Páginas" className="flex gap-2">
          <Button variant="outline" disabled={pagina === 1} onClick={() => ir(pagina - 1)}>
            Anterior
          </Button>
          <Button variant="outline" disabled={pagina === paginas} onClick={() => ir(pagina + 1)}>
            Siguiente
          </Button>
        </nav>
      )}
    </div>
  )
}

export function Vacio({ titulo, detalle }: { titulo: string; detalle: string }) {
  return (
    <Card>
      <CardContent className="grid justify-items-center gap-1 py-10 text-center">
        <p className="font-medium">{titulo}</p>
        <p className="text-muted-foreground">{detalle}</p>
      </CardContent>
    </Card>
  )
}
