import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { AvisoError, MensajeCampo } from '@/components/AvisosFormulario'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/api'
import { errorDeCodigos } from '@/lib/codigos-barras'
import type { ProductoDetallado } from '@/lib/detalle-producto'
import { ESTILO_SELECT } from '@/lib/estilos'
import { mensajeDeError, usePermisos } from '@/lib/permisos'
import { nombrePresentacion, type Presentacion } from '@/lib/presentaciones'
import {
  aTextoCantidad,
  campoRechazado,
  leerCantidad,
  UNIDADES,
  type UnidadMedida,
} from '@/lib/productos'
import { conVariante } from '@/lib/stock'

// Un producto simple o una de sus variantes.
type Dueno = { id: string; variante: string | null; presentaciones: Presentacion[] }

type Errores = { nombre?: string; unidades?: string; codigo?: string }

function erroresDe(nombre: string, unidades: string, codigo: string, unidad: UnidadMedida) {
  const errores: Errores = {}
  if (!nombre.trim()) errores.nombre = 'Ingresá el nombre'
  const trae = leerCantidad(unidades)
  if (unidad === 'UNIDAD' && (trae === null || !Number.isInteger(trae) || trae < 2)) {
    errores.unidades = 'Ingresá un número entero, de 2 o más'
  } else if (!trae) {
    errores.unidades = 'Ingresá un número mayor que 0, con hasta 3 decimales'
  }
  const errorCodigo = errorDeCodigos({ lista: [], texto: codigo })
  if (errorCodigo) errores.codigo = errorCodigo
  return errores
}

function Formulario({
  duenos,
  presentacion,
  unidad,
  onListo,
}: {
  // Con variantes, al agregar una se elige de cuál es.
  duenos: Dueno[]
  // null = una nueva.
  presentacion: Presentacion | null
  unidad: UnidadMedida
  onListo: () => void
}) {
  const id = useId()
  const queryClient = useQueryClient()
  const [productoId, setProductoId] = useState(duenos[0].id)
  const [nombre, setNombre] = useState(presentacion?.nombre ?? '')
  const [unidades, setUnidades] = useState(aTextoCantidad(presentacion?.unidades))
  const [codigo, setCodigo] = useState(presentacion?.codigoBarras ?? '')
  const [errores, setErrores] = useState<Errores>({})
  const trae = leerCantidad(unidades)

  const guardar = useMutation({
    mutationFn: () => {
      const ruta = `/productos/${productoId}/presentaciones`
      const datos = { nombre, unidades: trae, codigoBarras: codigo }
      return presentacion
        ? api.patch(`${ruta}/${presentacion.id}`, datos)
        : api.post(ruta, datos)
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['stock'] })
      onListo()
    },
    onError: (error) => {
      if (!campoRechazado(error)) return
      setErrores({ codigo: mensajeDeError(error, 'Ya lo usa otro producto') })
    },
  })
  const cambiar = (escribir: () => void) => {
    escribir()
    setErrores({})
    guardar.reset()
  }

  return (
    <form
      noValidate
      className="grid gap-3 rounded-lg bg-muted/40 p-3"
      onSubmit={(e) => {
        e.preventDefault()
        const nuevos = erroresDe(nombre, unidades, codigo, unidad)
        setErrores(nuevos)
        if (!Object.keys(nuevos).length) guardar.mutate()
      }}
    >
      {!presentacion && duenos.length > 1 && (
        <div className="grid justify-items-start gap-1">
          <Label htmlFor={`${id}-variante`}>Variante</Label>
          <select
            id={`${id}-variante`}
            className={`${ESTILO_SELECT} max-w-full`}
            value={productoId}
            onChange={(e) => cambiar(() => setProductoId(e.target.value))}
          >
            {duenos.map((d) => (
              <option key={d.id} value={d.id}>
                {d.variante}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="grid content-start gap-1">
          <Label htmlFor={`${id}-nombre`}>Nombre</Label>
          <Input
            id={`${id}-nombre`}
            autoFocus
            autoComplete="off"
            maxLength={50}
            placeholder="Ej.: Caja"
            aria-invalid={!!errores.nombre}
            value={nombre}
            onChange={(e) => cambiar(() => setNombre(e.target.value))}
          />
          <MensajeCampo error={errores.nombre} />
        </div>
        <div className="grid content-start gap-1">
          <Label htmlFor={`${id}-unidades`}>
            {unidad === 'UNIDAD' ? 'Cuántas unidades trae' : `Cuánto trae (${UNIDADES[unidad].por})`}
          </Label>
          <Input
            id={`${id}-unidades`}
            inputMode="decimal"
            autoComplete="off"
            placeholder="Ej.: 12"
            aria-invalid={!!errores.unidades}
            value={unidades}
            onChange={(e) => cambiar(() => setUnidades(e.target.value))}
          />
          <MensajeCampo error={errores.unidades} />
        </div>
        <div className="grid content-start gap-1">
          <Label htmlFor={`${id}-codigo`}>Código de barras (opcional)</Label>
          <Input
            id={`${id}-codigo`}
            autoComplete="off"
            aria-invalid={!!errores.codigo}
            value={codigo}
            onChange={(e) => cambiar(() => setCodigo(e.target.value))}
            onKeyDown={(e) => {
              // El lector termina con Enter: carga el código, no guarda.
              if (e.key === 'Enter') e.preventDefault()
            }}
          />
          <MensajeCampo error={errores.codigo} ayuda="El del bulto, no el de la unidad." />
        </div>
      </div>
      {presentacion && (
        <p className="text-sm text-muted-foreground">
          Si cambiás cuánto trae, vale para lo que ingreses desde ahora. Lo anterior queda igual.
        </p>
      )}
      {guardar.isError && !campoRechazado(guardar.error) && (
        <AvisoError
          error={guardar.error}
          generico="No pudimos guardar la presentación. Probá de nuevo en unos minutos."
        />
      )}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={guardar.isPending}>
          {guardar.isPending ? 'Guardando…' : 'Guardar presentación'}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={guardar.isPending}
          onClick={onListo}
        >
          Cancelar
        </Button>
      </div>
    </form>
  )
}

function Quitar({
  productoId,
  presentacion,
  nombre,
  onListo,
}: {
  productoId: string
  presentacion: Presentacion
  nombre: string
  onListo: () => void
}) {
  const queryClient = useQueryClient()
  const quitar = useMutation({
    mutationFn: () => api.delete(`/productos/${productoId}/presentaciones/${presentacion.id}`),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['stock'] })
      onListo()
    },
  })
  return (
    <div className="grid gap-3 rounded-lg bg-muted/40 p-3">
      <p>
        <span className="font-medium wrap-anywhere">¿Quitar {nombre}?</span> El stock y los
        movimientos no cambian.
      </p>
      {quitar.isError && (
        <AvisoError
          error={quitar.error}
          generico="No pudimos quitar la presentación. Probá de nuevo en unos minutos."
        />
      )}
      <div className="flex gap-2">
        <Button
          size="sm"
          variant="destructive"
          disabled={quitar.isPending}
          onClick={() => quitar.mutate()}
        >
          {quitar.isPending ? 'Quitando…' : 'Quitar'}
        </Button>
        <Button size="sm" variant="ghost" disabled={quitar.isPending} onClick={onListo}>
          Cancelar
        </Button>
      </div>
    </div>
  )
}

// Lo que está abierto: una nueva, o la que se edita o se quita.
type Abierto = { que: 'agregar' } | { que: 'editar' | 'quitar'; id: string } | null

// En qué bultos viene el producto, para ingresar por bulto y vender por unidad (HU-02-09).
export function Presentaciones({ producto }: { producto: ProductoDetallado }) {
  const { data: mios, puede } = usePermisos()
  const [abierto, setAbierto] = useState<Abierto>(null)
  const { conVariantes, nombre, unidadMedida, variantes } = producto
  const duenos: Dueno[] = conVariantes ? variantes : [{ ...producto, variante: null }]
  const filas = duenos.flatMap((dueno) =>
    dueno.presentaciones.map((presentacion) => ({ dueno, presentacion })),
  )
  const edita = puede('productos.editar')
  const incluidas = mios?.plan?.funciones.includes('PRODUCTOS_AVANZADOS') ?? false
  // Si el plan no las incluye, lo ve quien puede cambiar de plan.
  if (!mios || (!filas.length && !(edita && (incluidas || mios.rol?.esAdministrador)))) return null
  const cerrar = () => setAbierto(null)

  return (
    <Card>
      <CardHeader>
        <CardTitle>Presentaciones</CardTitle>
        <CardDescription>
          Los bultos en los que lo comprás. Ingresás el stock por bulto y se guarda por{' '}
          {UNIDADES[unidadMedida].por}.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 text-sm">
        {filas.length > 0 && (
          <ul className="grid">
            {filas.map(({ dueno, presentacion }) => {
              const { id, codigoBarras } = presentacion
              const texto = nombrePresentacion(presentacion, unidadMedida)
              const deQue = `${texto} de ${conVariante({ nombre, variante: dueno.variante })}`
              if (abierto && abierto.que !== 'agregar' && abierto.id === id) {
                return (
                  <li key={id} className="border-t py-3 first:border-t-0 first:pt-0">
                    {abierto.que === 'editar' ? (
                      <Formulario
                        duenos={[dueno]}
                        presentacion={presentacion}
                        unidad={unidadMedida}
                        onListo={cerrar}
                      />
                    ) : (
                      <Quitar
                        productoId={dueno.id}
                        presentacion={presentacion}
                        nombre={deQue}
                        onListo={cerrar}
                      />
                    )}
                  </li>
                )
              }
              return (
                <li
                  key={id}
                  className="flex items-center gap-2 border-t py-3 first:border-t-0 first:pt-0"
                >
                  <span className="min-w-0 flex-1 wrap-anywhere">
                    <span className="font-medium">{texto}</span>
                    {dueno.variante && (
                      <span className="text-muted-foreground"> ({dueno.variante})</span>
                    )}
                    <span className="block text-xs text-muted-foreground">
                      {codigoBarras ? `Código de barras: ${codigoBarras}` : 'Sin código de barras'}
                    </span>
                  </span>
                  {edita && incluidas && (
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      title="Editar"
                      aria-label={`Editar ${deQue}`}
                      onClick={() => setAbierto({ que: 'editar', id })}
                    >
                      <Pencil aria-hidden />
                    </Button>
                  )}
                  {edita && (
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      title="Quitar"
                      aria-label={`Quitar ${deQue}`}
                      onClick={() => setAbierto({ que: 'quitar', id })}
                    >
                      <Trash2 aria-hidden />
                    </Button>
                  )}
                </li>
              )
            })}
          </ul>
        )}
        {edita && !incluidas && (
          <p className="text-muted-foreground">
            Tu plan{mios.plan ? ` ${mios.plan.nombre}` : ''} no incluye la compra por bulto.{' '}
            {mios.rol?.esAdministrador && (
              <Link to="/planes" className="underline">
                Ver planes
              </Link>
            )}
          </p>
        )}
        {edita &&
          incluidas &&
          (abierto?.que === 'agregar' ? (
            <Formulario
              duenos={duenos}
              presentacion={null}
              unidad={unidadMedida}
              onListo={cerrar}
            />
          ) : (
            <Button
              variant="outline"
              size="sm"
              className="justify-self-start"
              onClick={() => setAbierto({ que: 'agregar' })}
            >
              <Plus aria-hidden /> Agregar presentación
            </Button>
          ))}
      </CardContent>
    </Card>
  )
}
