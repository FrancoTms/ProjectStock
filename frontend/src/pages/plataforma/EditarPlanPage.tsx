import { useMutation } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { mensajeDeError } from '@/lib/permisos'
import {
  cantidadDeEmpresas,
  type Funcion,
  nombreDeFuncion,
  type PlanEditado,
  type PlanPlataforma,
  textoDeCambio,
  useCambiarPlanes,
  usePlanesPlataforma,
  type VistaPreviaPlan,
} from '@/lib/planes-plataforma'
import { apiPlataforma } from '@/lib/plataforma'

const LIMITES = [
  { campo: 'maxUsuarios', titulo: 'Usuarios' },
  { campo: 'maxAdministradores', titulo: 'Administradores' },
  { campo: 'maxSucursales', titulo: 'Sucursales' },
] as const

// Los números se editan como texto: "" es sin límite, o precio a definir.
const aFormulario = (plan: PlanPlataforma) => ({
  precioMensual: plan.precioMensual ?? '',
  maxUsuarios: plan.maxUsuarios?.toString() ?? '',
  maxAdministradores: plan.maxAdministradores?.toString() ?? '',
  maxSucursales: plan.maxSucursales?.toString() ?? '',
  funciones: plan.funciones,
  descripcion: plan.descripcion ?? '',
  usuariosDescripcion: plan.usuariosDescripcion,
  caracteristicas: plan.caracteristicas,
})

const aNumero = (texto: string) => (texto.trim() === '' ? null : Number(texto))

// Qué cambia y a quién alcanza, antes de confirmar.
function Confirmacion({
  vista: { cambios, empresas, superan },
  funciones,
  guardando,
  onConfirmar,
  onVolver,
}: {
  vista: VistaPreviaPlan
  funciones: Funcion[]
  guardando: boolean
  onConfirmar: () => void
  onVolver: () => void
}) {
  const cambia = (...campos: string[]) => cambios.some(({ campo }) => campos.includes(campo))
  const cambiaUso = cambia('maxUsuarios', 'maxAdministradores', 'maxSucursales', 'funcion')
  const excesos = [
    { cantidad: superan.usuarios, que: 'usuarios' },
    { cantidad: superan.administradores, que: 'administradores' },
    { cantidad: superan.sucursales, que: 'sucursales' },
  ].filter(({ cantidad }) => cantidad > 0)

  return (
    <Card>
      <CardHeader>
        <CardTitle>Revisá los cambios</CardTitle>
        <CardDescription>Todavía no se guardó nada.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <ul className="list-disc pl-5 text-sm">
          {cambios.map((cambio) => (
            <li key={`${cambio.campo}-${cambio.nombre}`}>{textoDeCambio(cambio, funciones)}</li>
          ))}
        </ul>
        <div className="grid gap-2 rounded-lg border bg-muted/40 p-4 text-sm">
          <p className="font-medium">
            {empresas === 0
              ? 'Hoy ninguna empresa tiene este plan.'
              : `${empresas === 1 ? 'Afecta a' : 'Afecta a las'} ${cantidadDeEmpresas(empresas)} con este plan.`}
          </p>
          {empresas > 0 && cambia('precioMensual') && (
            <p>El precio nuevo rige desde la próxima renovación.</p>
          )}
          {empresas > 0 && cambiaUso && (
            <p>Los límites y las funciones cambian apenas confirmes.</p>
          )}
          {excesos.map(({ cantidad, que }) => (
            <p key={que} className="font-medium text-destructive">
              {cantidadDeEmpresas(cantidad)} {cantidad === 1 ? 'ya tiene' : 'ya tienen'} más {que}{' '}
              que el límite nuevo.
            </p>
          ))}
          {excesos.length > 0 && (
            <p>No se desactiva nada, pero no se puede sumar más hasta estar dentro del límite.</p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button disabled={guardando} onClick={onConfirmar}>
            {guardando ? 'Guardando…' : 'Confirmar cambios'}
          </Button>
          <Button variant="ghost" disabled={guardando} onClick={onVolver}>
            Seguir editando
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

function Formulario({ plan, funciones }: { plan: PlanPlataforma; funciones: Funcion[] }) {
  const navigate = useNavigate()
  const [datos, setDatos] = useState(() => aFormulario(plan))
  // La versión que se abrió: si la lista se refresca sola, no hay que dar por vistos
  // los cambios de otra persona.
  const [actualizadoEn] = useState(plan.actualizadoEn)
  const [error, setError] = useState<string | null>(null)

  const editado = (): PlanEditado => ({
    ...datos,
    precioMensual: aNumero(datos.precioMensual),
    maxUsuarios: aNumero(datos.maxUsuarios),
    maxAdministradores: aNumero(datos.maxAdministradores),
    maxSucursales: aNumero(datos.maxSucursales),
    actualizadoEn,
  })
  const mostrarError = (e: unknown) =>
    setError(mensajeDeError(e, 'No pudimos guardar el plan. Probá de nuevo en unos minutos.'))

  const revisar = useMutation({
    mutationFn: async () =>
      (await apiPlataforma.post<VistaPreviaPlan>(`/planes/${plan.codigo}/vista-previa`, editado()))
        .data,
    onSuccess: ({ cambios }) => {
      if (!cambios.length) setError('No hay cambios para guardar')
      else window.scrollTo({ top: 0 })
    },
    onError: mostrarError,
  })
  const guardar = useCambiarPlanes(() =>
    apiPlataforma.put(`/planes/${plan.codigo}`, editado()),
  )

  const enviar = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    // Con un número mal escrito el navegador entrega "", que acá sería "sin límite".
    const invalido = e.currentTarget.querySelector<HTMLInputElement>('input[type=number]:invalid')
    if (invalido) {
      setError(
        invalido.id === 'precioMensual'
          ? 'El precio tiene que ser un número desde 0, con hasta dos decimales'
          : 'Los límites tienen que ser números enteros desde 1',
      )
      invalido.focus()
      return
    }
    setError(null)
    revisar.mutate()
  }

  const alerta = error && (
    <p role="alert" className="text-destructive">
      {error}
    </p>
  )

  if (revisar.data?.cambios.length) {
    return (
      <>
        {alerta}
        <Confirmacion
          vista={revisar.data}
          funciones={funciones}
          guardando={guardar.isPending}
          onVolver={() => {
            setError(null)
            revisar.reset()
          }}
          onConfirmar={() =>
            guardar.mutate(undefined, {
              onSuccess: () => navigate('/plataforma/planes'),
              onError: mostrarError,
            })
          }
        />
      </>
    )
  }

  return (
    <form noValidate className="grid gap-6" onSubmit={enviar}>
      <Card>
        <CardHeader>
          <CardTitle>Precio y límites</CardTitle>
          <CardDescription>
            Dejá el precio vacío para mostrarlo "A definir", y un límite vacío para no ponerle tope.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="grid content-start gap-2">
            <Label htmlFor="precioMensual">Precio por mes (pesos)</Label>
            <Input
              id="precioMensual"
              type="number"
              min={0}
              step="0.01"
              placeholder="A definir"
              value={datos.precioMensual}
              onChange={(e) => setDatos({ ...datos, precioMensual: e.target.value })}
            />
          </div>
          {LIMITES.map(({ campo, titulo }) => (
            <div key={campo} className="grid content-start gap-2">
              <Label htmlFor={campo}>{titulo}</Label>
              <Input
                id={campo}
                type="number"
                min={1}
                step={1}
                placeholder="Sin límite"
                value={datos[campo]}
                onChange={(e) => setDatos({ ...datos, [campo]: e.target.value })}
              />
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Funciones</CardTitle>
          <CardDescription>
            Lo que el sistema habilita con este plan. Lo que está en todos los planes no aparece acá.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-2 text-sm md:grid-cols-2">
          {funciones.map(({ codigo }) => (
            <label key={codigo} className="flex items-start gap-2">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={datos.funciones.includes(codigo)}
                onChange={(e) =>
                  setDatos({
                    ...datos,
                    funciones: e.target.checked
                      ? [...datos.funciones, codigo]
                      : datos.funciones.filter((f) => f !== codigo),
                  })
                }
              />
              {nombreDeFuncion(codigo, funciones)}
            </label>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Textos de la comparación</CardTitle>
          <CardDescription>
            Es lo que lee el cliente al elegir un plan. No se actualizan solos: si cambiaste un
            límite o una función, revisalos.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <div className="grid content-start gap-2">
            <Label htmlFor="descripcion">Descripción</Label>
            <Input
              id="descripcion"
              maxLength={190}
              value={datos.descripcion}
              onChange={(e) => setDatos({ ...datos, descripcion: e.target.value })}
            />
          </div>
          <div className="grid content-start gap-2">
            <Label htmlFor="usuariosDescripcion">Usuarios</Label>
            <Input
              id="usuariosDescripcion"
              maxLength={190}
              value={datos.usuariosDescripcion}
              onChange={(e) => setDatos({ ...datos, usuariosDescripcion: e.target.value })}
            />
          </div>
          {datos.caracteristicas.map(({ titulo, valor }, fila) => (
            <div key={titulo} className="grid content-start gap-2">
              <Label htmlFor={`fila-${fila}`}>{titulo}</Label>
              <Input
                id={`fila-${fila}`}
                maxLength={200}
                value={valor}
                onChange={(e) =>
                  setDatos({
                    ...datos,
                    caracteristicas: datos.caracteristicas.map((c, i) =>
                      i === fila ? { ...c, valor: e.target.value } : c,
                    ),
                  })
                }
              />
            </div>
          ))}
        </CardContent>
      </Card>

      {alerta}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={revisar.isPending}>
          Revisar cambios
        </Button>
        <Button variant="ghost" asChild>
          <Link to="/plataforma/planes">Cancelar</Link>
        </Button>
      </div>
    </form>
  )
}

// Precio, límites, funciones y textos de un plan (HU-01-45).
export function EditarPlanPage() {
  const { codigo = '' } = useParams()
  const configuracion = usePlanesPlataforma()
  const plan = configuracion.data?.planes.find((p) => p.codigo === codigo)

  return (
    <>
      <Link
        to="/plataforma/planes"
        className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden /> Planes
      </Link>
      {configuracion.isPending && <p>Cargando…</p>}
      {(configuracion.isError || (configuracion.data && !plan)) && (
        <p role="alert" className="text-destructive">
          {configuracion.isError
            ? 'No pudimos cargar el plan. Probá de nuevo en unos minutos.'
            : 'Ese plan no existe'}
        </p>
      )}
      {plan && configuracion.data && (
        <>
          <div>
            <h1 className="text-xl font-medium">Plan {plan.nombre}</h1>
            <p className="text-sm text-muted-foreground">
              {cantidadDeEmpresas(plan.empresas)} con este plan
              {!plan.activo && ' · No se ofrece'}
            </p>
          </div>
          <Formulario plan={plan} funciones={configuracion.data.funciones} />
        </>
      )}
    </>
  )
}
