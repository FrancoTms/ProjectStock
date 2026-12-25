import { useMutation, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { ArrowLeft, X } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { AgregarProductos } from '@/components/AgregarProductos'
import { AvisoError } from '@/components/AvisosFormulario'
import { ElegirSucursal } from '@/components/ElegirSucursal'
import { Escaner } from '@/components/Escaner'
import { SinGuardar } from '@/components/SinGuardar'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { LARGO_OBSERVACION } from '@/lib/ajustes'
import { api } from '@/lib/api'
import { useCodigos } from '@/lib/escaneo'
import { ESTILO_SELECT } from '@/lib/estilos'
import {
  type Alcance,
  MAXIMO_SELECCION,
  type ProductoElegible,
  useOpcionesRecuento,
  useProductosParaContar,
} from '@/lib/recuentos'
import { conVariante } from '@/lib/stock'
import { useSucursalParaOperar } from '@/lib/sucursales'

const cuantos = (productos: number) =>
  productos === 1 ? '1 producto' : `${productos} productos`

const ALCANCES: { valor: Alcance; titulo: string }[] = [
  { valor: 'TOTAL', titulo: 'Todos los productos' },
  { valor: 'CATEGORIA', titulo: 'Una categoría' },
  { valor: 'SELECCION', titulo: 'Los productos que elija' },
]

// El otro recuento que ya tiene alguno de esos productos, para abrirlo.
const otroRecuento = (error: unknown) =>
  isAxiosError<{ recuentoId?: string }>(error) ? error.response?.data?.recuentoId : undefined

function Seleccion({
  elegidos,
  guardando,
  onElegidos,
}: {
  elegidos: ProductoElegible[]
  guardando: boolean
  onElegidos: (cambiar: (antes: ProductoElegible[]) => ProductoElegible[]) => void
}) {
  const campo = useRef<HTMLInputElement>(null)
  const [buscar, setBuscar] = useState('')
  const encontrados = useProductosParaContar(buscar)
  const agregar = (producto: ProductoElegible) =>
    onElegidos((antes) =>
      antes.some((p) => p.id === producto.id) ? antes : [producto, ...antes],
    )
  const { escanear, rechazados, descartar } = useCodigos(
    async (codigo) =>
      (await api.get<ProductoElegible>('/stock/recuentos/por-codigo', { params: { codigo } })).data,
    agregar,
  )
  return (
    <div className="grid gap-4">
      <Escaner
        campo={campo}
        guardando={guardando}
        rechazados={rechazados}
        onEscanear={(codigo) => void escanear(codigo)}
        onDescartar={descartar}
      />
      <AgregarProductos
        buscar={buscar}
        onBuscar={setBuscar}
        resultado={encontrados}
        detalle={({ id, sku }) =>
          elegidos.some((p) => p.id === id) ? `${sku} · Ya está en la lista` : sku
        }
        deshabilitado={guardando}
        onAgregar={agregar}
      />
      {elegidos.length > 0 && (
        <div className="grid gap-2 text-sm">
          <p role="status" className="font-medium">
            {elegidos.length === 1 ? '1 producto elegido' : `${elegidos.length} productos elegidos`}
          </p>
          <ul className="grid max-h-80 overflow-y-auto rounded-lg border">
            {elegidos.map((producto) => (
              <li
                key={producto.id}
                className="flex items-center gap-3 border-t px-3 py-2 first:border-t-0"
              >
                <span className="min-w-0 flex-1 wrap-anywhere">
                  {conVariante(producto)}
                  <span className="block text-xs text-muted-foreground">{producto.sku}</span>
                </span>
                <Button
                  size="icon-xs"
                  variant="ghost"
                  disabled={guardando}
                  title="Quitar"
                  aria-label={`Quitar ${conVariante(producto)}`}
                  onClick={() => onElegidos((antes) => antes.filter((p) => p.id !== producto.id))}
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

function Formulario({
  sucursal,
  elegidos,
  onElegidos,
  onIniciado,
}: {
  sucursal: { id: string; nombre: string }
  elegidos: ProductoElegible[]
  onElegidos: (cambiar: (antes: ProductoElegible[]) => ProductoElegible[]) => void
  onIniciado: (id: string) => void
}) {
  const id = useId()
  const queryClient = useQueryClient()
  const opciones = useOpcionesRecuento()
  const [alcance, setAlcance] = useState<Alcance>('TOTAL')
  const [categoriaId, setCategoriaId] = useState('')
  const [ocultarStock, setOcultarStock] = useState(false)
  const [observacion, setObservacion] = useState('')

  const iniciar = useMutation({
    mutationFn: async () =>
      (
        await api.post<{ id: string }>('/stock/recuentos', {
          sucursalId: sucursal.id,
          alcance,
          ...(alcance === 'CATEGORIA' && { categoriaId }),
          ...(alcance === 'SELECCION' && { productoIds: elegidos.map((p) => p.id) }),
          ocultarStock,
          observacion,
        })
      ).data,
    onSuccess: (iniciado) => onIniciado(iniciado.id),
    // Alguna categoría o producto pudo cambiar mientras tanto.
    onError: () => void queryClient.invalidateQueries({ queryKey: ['recuentos', 'opciones'] }),
  })

  if (opciones.isPending) return <p>Cargando…</p>
  if (opciones.isError) {
    return (
      <AvisoError
        error={opciones.error}
        generico="No pudimos cargar los productos. Probá de nuevo en unos minutos."
      />
    )
  }
  const { total, categorias } = opciones.data
  const productos = {
    TOTAL: total,
    CATEGORIA: categorias.find((c) => c.id === categoriaId)?.productos ?? 0,
    SELECCION: elegidos.length,
  }[alcance]
  const otro = otroRecuento(iniciar.error)

  return (
    <Card>
      <CardContent className="grid gap-6">
        <fieldset className="grid gap-2" disabled={iniciar.isPending}>
          <legend className="mb-2 text-sm font-medium">¿Qué vas a contar?</legend>
          {ALCANCES.map(({ valor, titulo }) => (
            <label key={valor} className="flex items-start gap-2 text-sm">
              <input
                type="radio"
                name="alcance"
                className="mt-1"
                checked={alcance === valor}
                onChange={() => {
                  setAlcance(valor)
                  iniciar.reset()
                }}
              />
              <span>
                {titulo}
                {valor === 'TOTAL' && (
                  <span className="text-muted-foreground"> ({cuantos(total)})</span>
                )}
              </span>
            </label>
          ))}
        </fieldset>
        {alcance === 'CATEGORIA' && (
          <div className="grid justify-items-start gap-2">
            <Label htmlFor={`${id}-categoria`}>Categoría</Label>
            {categorias.length ? (
              <select
                id={`${id}-categoria`}
                className={`${ESTILO_SELECT} max-w-full`}
                disabled={iniciar.isPending}
                value={categoriaId}
                onChange={(e) => {
                  setCategoriaId(e.target.value)
                  iniciar.reset()
                }}
              >
                <option value="">Elegí una categoría</option>
                {categorias.map((c) => (
                  <option key={c.id} value={c.id} disabled={!c.productos}>
                    {c.nombre} ({cuantos(c.productos)})
                  </option>
                ))}
              </select>
            ) : (
              <p className="text-sm text-muted-foreground">Todavía no hay categorías.</p>
            )}
          </div>
        )}
        {alcance === 'SELECCION' && (
          <Seleccion
            elegidos={elegidos}
            guardando={iniciar.isPending}
            onElegidos={(cambiar) => {
              onElegidos(cambiar)
              iniciar.reset()
            }}
          />
        )}
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            disabled={iniciar.isPending}
            checked={ocultarStock}
            onChange={(e) => setOcultarStock(e.target.checked)}
          />
          <span>
            Ocultar la cantidad del sistema mientras se cuenta
            <span className="block text-muted-foreground">
              Nadie la ve en el recuento hasta finalizarlo, así se cuenta sin saber cuánto debería
              haber. Después la ve quien puede aprobar recuentos.
            </span>
          </span>
        </label>
        <div className="grid gap-1">
          <Label htmlFor={`${id}-observacion`}>Observación (opcional)</Label>
          <Input
            id={`${id}-observacion`}
            autoComplete="off"
            disabled={iniciar.isPending}
            maxLength={LARGO_OBSERVACION}
            value={observacion}
            onChange={(e) => setObservacion(e.target.value)}
          />
        </div>
        {iniciar.isError && (
          <div className="grid gap-1 text-sm">
            <AvisoError
              error={iniciar.error}
              generico="No pudimos iniciar el recuento. Probá de nuevo en unos minutos."
            />
            {otro && (
              <Link to={`/stock/recuentos/${otro}`} className="font-medium underline">
                Abrir ese recuento
              </Link>
            )}
          </div>
        )}
        <div>
          <Button
            disabled={
              iniciar.isPending ||
              !productos ||
              (alcance === 'SELECCION' && productos > MAXIMO_SELECCION)
            }
            onClick={() => iniciar.mutate()}
          >
            {iniciar.isPending
              ? 'Armando la lista…'
              : productos
                ? `Empezar a contar ${cuantos(productos)}`
                : 'Empezar a contar'}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

// Elegir qué se cuenta y en qué sucursal (HU-02-33).
export function NuevoRecuentoPage() {
  const { sucursal, ...eleccion } = useSucursalParaOperar()
  // El catálogo es el mismo en todas: se mantienen al cambiar de sucursal.
  const [elegidos, setElegidos] = useState<ProductoElegible[]>([])
  const [iniciado, setIniciado] = useState('')

  if (iniciado) return <Navigate replace to={`/stock/recuentos/${iniciado}`} />
  return (
    <div className="mx-auto grid max-w-3xl gap-6 p-6">
      {elegidos.length > 0 && <SinGuardar que="productos" />}
      <div>
        <Link
          to="/stock/recuentos"
          className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden /> Recuentos
        </Link>
        <h1 className="text-xl font-medium">Nuevo recuento</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {sucursal ? `Se cuenta en ${sucursal.nombre}. ` : ''}Lo que se cuenta se guarda solo: se
          puede seguir después y entre varias personas.
        </p>
      </div>
      <ElegirSucursal {...eleccion} para="contar" />
      {sucursal && (
        <Formulario
          sucursal={sucursal}
          elegidos={elegidos}
          onElegidos={setElegidos}
          onIniciado={setIniciado}
        />
      )}
    </div>
  )
}
