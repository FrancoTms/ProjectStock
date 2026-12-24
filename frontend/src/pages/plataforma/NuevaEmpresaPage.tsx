import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Plus, Trash2 } from 'lucide-react'
import { useFieldArray, useForm, useWatch } from 'react-hook-form'
import { Link, useNavigate } from 'react-router-dom'
import { z } from 'zod'
import { MensajeCampo } from '@/components/AvisosFormulario'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { mensajeDeError } from '@/lib/permisos'
import { formatearPrecio } from '@/lib/planes'
import { usePlanesPlataforma } from '@/lib/planes-plataforma'
import { apiPlataforma, CORREO_NO_ENVIADO, type EmpresaInvitada } from '@/lib/plataforma'
import { sucursalSchema } from '@/lib/sucursales'

const empresaSchema = z.object({
  nombre: z
    .string()
    .trim()
    .min(1, 'Ingresá el nombre de la empresa')
    .max(100, 'El nombre no puede superar los 100 caracteres'),
  email: z
    .string()
    .trim()
    .pipe(z.email('Ingresá un correo válido'))
    .pipe(z.string().max(191, 'El correo no puede superar los 191 caracteres')),
  plan: z.string().min(1, 'Elegí un plan'),
  sucursales: z.array(sucursalSchema).min(1),
})

type EmpresaForm = z.infer<typeof empresaSchema>

const SUCURSAL_VACIA = { nombre: '', direccion: '', telefono: '' }

const CAMPOS_SUCURSAL = [
  { campo: 'nombre', label: 'Nombre', type: 'text' },
  { campo: 'direccion', label: 'Dirección (opcional)', type: 'text' },
  { campo: 'telefono', label: 'Teléfono (opcional)', type: 'tel' },
] as const

const cantidad = (maximo: number) => `${maximo} ${maximo === 1 ? 'sucursal' : 'sucursales'}`

// Alta asistida (HU-01-37): StockAI deja la empresa configurada e invita al Dueño.
export function NuevaEmpresaPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const planes = usePlanesPlataforma()
  const ofrecidos = planes.data?.planes.filter((plan) => plan.activo)
  const {
    control,
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<EmpresaForm>({
    resolver: zodResolver(empresaSchema),
    defaultValues: {
      nombre: '',
      email: '',
      plan: '',
      sucursales: [{ ...SUCURSAL_VACIA, nombre: 'Casa central' }],
    },
  })
  const sucursales = useFieldArray({ control, name: 'sucursales' })
  const codigo = useWatch({ control, name: 'plan' })
  const plan = ofrecidos?.find((p) => p.codigo === codigo)
  const maximo = plan?.maxSucursales ?? null
  const cargadas = sucursales.fields.length
  const sobran = maximo !== null && cargadas > maximo

  const crear = useMutation({
    mutationFn: async (datos: EmpresaForm) =>
      (await apiPlataforma.post<EmpresaInvitada>('/empresas', datos)).data,
    onSuccess: ({ correoEnviado, ...empresa }) => {
      queryClient.setQueryData(['plataforma', 'empresa', empresa.id], empresa)
      void queryClient.invalidateQueries({ queryKey: ['plataforma', 'empresas'] })
      // Cada plan muestra cuántas empresas lo tienen.
      void queryClient.invalidateQueries({ queryKey: ['plataforma', 'planes'] })
      const aviso = correoEnviado
        ? {
            tipo: 'ok',
            texto: `Empresa creada. Enviamos la invitación a ${empresa.invitacionDueno?.email}.`,
          }
        : { tipo: 'error', texto: `La empresa quedó creada. ${CORREO_NO_ENVIADO}` }
      return navigate(`/plataforma/empresas/${empresa.id}`, { replace: true, state: { aviso } })
    },
  })

  return (
    <>
      <Link
        to="/plataforma"
        className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden /> Empresas
      </Link>
      <Card>
        <CardHeader>
          <CardTitle>Nueva empresa</CardTitle>
          <CardDescription>
            La empresa queda configurada y pendiente de activación hasta que el dueño acepta la
            invitación que le mandamos por correo.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            noValidate
            className="grid gap-6"
            onSubmit={handleSubmit((datos) => {
              if (!sobran) crear.mutate(datos)
            })}
          >
            <div className="grid items-start gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor="nombre">Nombre de la empresa</Label>
                <Input id="nombre" aria-invalid={!!errors.nombre} {...register('nombre')} />
                <MensajeCampo error={errors.nombre?.message} />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="email">Correo del dueño</Label>
                <Input
                  id="email"
                  type="email"
                  aria-invalid={!!errors.email}
                  {...register('email')}
                />
                <MensajeCampo error={errors.email?.message} />
              </div>
            </div>

            <fieldset className="grid gap-2">
              <legend className="mb-2 font-medium">Plan</legend>
              {planes.isPending && <p>Cargando planes…</p>}
              {planes.isError && (
                <p role="alert" className="text-destructive">
                  No pudimos cargar los planes. Recargá la página.
                </p>
              )}
              <div className="grid gap-2 sm:grid-cols-3">
                {ofrecidos?.map((p) => (
                  <label
                    key={p.codigo}
                    className="flex cursor-pointer gap-3 rounded-lg border p-3 has-checked:border-primary has-checked:bg-slate-50"
                  >
                    <input type="radio" value={p.codigo} className="mt-1" {...register('plan')} />
                    <span className="grid gap-0.5 text-sm">
                      <span className="font-medium">
                        {p.nombre} · {formatearPrecio(p.precioMensual)}
                      </span>
                      <span className="text-muted-foreground">{p.usuariosDescripcion}</span>
                      <span className="text-muted-foreground">
                        {p.maxSucursales === null
                          ? 'Sucursales sin límite'
                          : `Hasta ${cantidad(p.maxSucursales)}`}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
              <MensajeCampo
                error={errors.plan?.message}
                ayuda="Queda activo desde el alta, sin vencimiento hasta que registres el primer pago."
              />
            </fieldset>

            <fieldset className="grid gap-3">
              <legend className="mb-2 font-medium">Sucursales</legend>
              {sucursales.fields.map((fila, i) => (
                <div
                  key={fila.id}
                  role="group"
                  aria-label={`Sucursal ${i + 1}`}
                  className="grid gap-3 rounded-lg border p-3"
                >
                  <div className="flex h-8 items-center justify-between text-sm text-muted-foreground">
                    {i === 0 ? 'Sucursal principal' : `Sucursal ${i + 1}`}
                    {i > 0 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={`Quitar sucursal ${i + 1}`}
                        onClick={() => sucursales.remove(i)}
                      >
                        <Trash2 aria-hidden /> Quitar
                      </Button>
                    )}
                  </div>
                  <div className="grid items-start gap-3 sm:grid-cols-3">
                    {CAMPOS_SUCURSAL.map(({ campo, label, type }) => {
                      const error = errors.sucursales?.[i]?.[campo]?.message
                      const id = `sucursal-${i}-${campo}`
                      return (
                        <div key={campo} className="grid gap-2">
                          <Label htmlFor={id}>{label}</Label>
                          <Input
                            id={id}
                            type={type}
                            aria-invalid={!!error}
                            {...register(`sucursales.${i}.${campo}`)}
                          />
                          <MensajeCampo error={error} />
                        </div>
                      )
                    })}
                  </div>
                </div>
              ))}
              {sobran && (
                <p role="alert" className="text-sm text-destructive">
                  El plan {plan?.nombre} permite hasta {cantidad(maximo)}. Quitá las que sobran o
                  elegí otro plan.
                </p>
              )}
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  type="button"
                  variant="outline"
                  disabled={!plan || (maximo !== null && cargadas >= maximo)}
                  onClick={() => sucursales.append(SUCURSAL_VACIA)}
                >
                  <Plus aria-hidden /> Agregar sucursal
                </Button>
                {!plan && (
                  <span className="text-sm text-muted-foreground">
                    Elegí el plan para saber cuántas podés cargar.
                  </span>
                )}
                {plan && maximo !== null && cargadas === maximo && (
                  <span className="text-sm text-muted-foreground">
                    El plan {plan.nombre} permite hasta {cantidad(maximo)}.
                  </span>
                )}
              </div>
            </fieldset>

            {crear.isError && (
              <p role="alert" className="text-destructive">
                {mensajeDeError(
                  crear.error,
                  'No pudimos crear la empresa. Probá de nuevo en unos minutos.',
                )}
              </p>
            )}
            <div className="flex gap-2">
              <Button type="submit" size="lg" disabled={crear.isPending || sobran}>
                {crear.isPending ? 'Creando…' : 'Crear empresa e invitar al dueño'}
              </Button>
              <Button variant="ghost" size="lg" asChild>
                <Link to="/plataforma">Cancelar</Link>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </>
  )
}
