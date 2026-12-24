import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { type ComponentProps, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link } from 'react-router-dom'
import { z } from 'zod'
import { VerificacionDosPasos } from '@/components/VerificacionDosPasos'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/api'
import { AYUDA_PASSWORD, passwordNueva } from '@/lib/password'
import { useFormato } from '@/lib/preferencias'
import { useUsuarioActual } from '@/lib/usuario'

type Perfil = {
  nombre: string
  apellido: string | null
  email: string
  // Cuenta del personal del plan Intermedio: correo y contraseña los maneja el administrador.
  esCompartida: boolean
  actualizadoEn: string
}

const datosSchema = z.object({
  nombre: z
    .string()
    .trim()
    .min(1, 'Ingresá tu nombre')
    .max(100, 'El nombre no puede superar los 100 caracteres'),
  apellido: z.string().trim().max(100, 'El apellido no puede superar los 100 caracteres'),
  email: z.string().trim().toLowerCase().pipe(z.email('Ingresá un correo válido')),
})

type DatosForm = z.infer<typeof datosSchema>

const passwordSchema = z
  .object({
    passwordActual: z.string().min(1, 'Ingresá tu contraseña actual'),
    passwordNueva,
    confirmacion: z.string().min(1, 'Repetí la contraseña nueva'),
  })
  .refine(({ passwordNueva, confirmacion }) => passwordNueva === confirmacion, {
    path: ['confirmacion'],
    message: 'Las contraseñas no coinciden',
    when: ({ value }) => !!(value as PasswordForm).confirmacion,
  })

type PasswordForm = { passwordActual: string; passwordNueva: string; confirmacion: string }

type CampoProps = ComponentProps<typeof Input> & {
  id: string
  label: string
  error?: string
  ayuda?: string
}

export function Campo({ id, label, error, ayuda, ...input }: CampoProps) {
  const texto = error ?? ayuda
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        aria-invalid={!!error}
        aria-describedby={texto ? `${id}-texto` : undefined}
        {...input}
      />
      {texto && (
        <p id={`${id}-texto`} className={error ? 'text-destructive' : 'text-muted-foreground'}>
          {texto}
        </p>
      )}
    </div>
  )
}

export function Aviso({ children }: { children: string }) {
  return (
    <p role="status" className="rounded-lg bg-green-50 p-3 text-green-800">
      {children}
    </p>
  )
}

function DatosPersonales({ perfil }: { perfil: Perfil }) {
  const queryClient = useQueryClient()
  const formato = useFormato()
  const [guardado, setGuardado] = useState(false)
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isDirty },
  } = useForm<DatosForm>({
    resolver: zodResolver(datosSchema),
    defaultValues: {
      nombre: perfil.nombre,
      apellido: perfil.apellido ?? '',
      email: perfil.email,
    },
  })

  const actualizar = useMutation({
    mutationFn: async (datos: Partial<DatosForm>) =>
      (await api.patch<Perfil>('/perfil', datos)).data,
    onMutate: () => setGuardado(false),
    onSuccess: (nuevo) => {
      queryClient.setQueryData(['perfil'], nuevo)
      // El panel muestra el nombre desde /auth/me.
      void queryClient.invalidateQueries({ queryKey: ['usuario'] })
      reset({ nombre: nuevo.nombre, apellido: nuevo.apellido ?? '', email: nuevo.email })
      setGuardado(true)
    },
    onError: (error) => {
      if (isAxiosError(error) && error.response?.status === 409) {
        setError('email', { message: 'Ese correo ya está en uso' }, { shouldFocus: true })
      } else {
        setError('root', { message: 'No pudimos guardar los cambios. Probá de nuevo en unos minutos.' })
      }
    },
  })

  return (
    <Card>
      <CardHeader>
        <CardTitle>Datos personales</CardTitle>
        <CardDescription>
          Última actualización: {formato.fecha(perfil.actualizadoEn, true)}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          noValidate
          className="grid gap-4"
          onSubmit={handleSubmit((datos) =>
            actualizar.mutate(perfil.esCompartida ? { ...datos, email: undefined } : datos),
          )}
        >
          {guardado && <Aviso>Guardamos tus datos.</Aviso>}
          <Campo
            id="nombre"
            label="Nombre"
            autoComplete="given-name"
            error={errors.nombre?.message}
            {...register('nombre')}
          />
          <Campo
            id="apellido"
            label="Apellido"
            autoComplete="family-name"
            error={errors.apellido?.message}
            {...register('apellido')}
          />
          <Campo
            id="email"
            label="Correo"
            type="email"
            autoComplete="email"
            readOnly={perfil.esCompartida}
            error={errors.email?.message}
            ayuda={
              perfil.esCompartida
                ? 'Es la cuenta compartida del personal: el correo lo cambia el administrador.'
                : undefined
            }
            {...register('email')}
          />
          {errors.root && (
            <p role="alert" className="text-destructive">
              {errors.root.message}
            </p>
          )}
          <Button type="submit" disabled={!isDirty || actualizar.isPending}>
            {actualizar.isPending ? 'Guardando…' : 'Guardar cambios'}
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}

type CambioPasswordProps = {
  titulo?: string
  descripcion?: string
  // Si viene, se llama en vez de mostrar el aviso (cambio de contraseña inicial).
  onCambiada?: () => void
}

export function CambioPassword({
  titulo = 'Cambiar contraseña',
  descripcion = 'Se van a cerrar tus sesiones en otros dispositivos.',
  onCambiada,
}: CambioPasswordProps) {
  const [cambiada, setCambiada] = useState(false)
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors },
  } = useForm<PasswordForm>({
    resolver: zodResolver(passwordSchema),
    defaultValues: { passwordActual: '', passwordNueva: '', confirmacion: '' },
  })

  const cambiar = useMutation({
    mutationFn: ({ passwordActual, passwordNueva }: PasswordForm) =>
      api.patch('/perfil/password', { passwordActual, passwordNueva }),
    onMutate: () => setCambiada(false),
    onSuccess: () => {
      reset()
      if (onCambiada) onCambiada()
      else setCambiada(true)
    },
    onError: (error) => {
      const mensaje = isAxiosError<{ message?: unknown }>(error)
        ? error.response?.data?.message
        : undefined
      if (mensaje === 'La contraseña actual no es correcta') {
        setError('passwordActual', { message: mensaje }, { shouldFocus: true })
      } else if (mensaje === 'La contraseña nueva tiene que ser distinta de la actual') {
        setError('passwordNueva', { message: mensaje }, { shouldFocus: true })
      } else {
        setError('root', {
          message: 'No pudimos cambiar la contraseña. Probá de nuevo en unos minutos.',
        })
      }
    },
  })

  return (
    <Card>
      <CardHeader>
        <CardTitle>{titulo}</CardTitle>
        <CardDescription>{descripcion}</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          noValidate
          className="grid gap-4"
          onSubmit={handleSubmit((datos) => cambiar.mutate(datos))}
        >
          {cambiada && <Aviso>Cambiamos tu contraseña.</Aviso>}
          <Campo
            id="passwordActual"
            label="Contraseña actual"
            type="password"
            autoComplete="current-password"
            error={errors.passwordActual?.message}
            {...register('passwordActual')}
          />
          <Campo
            id="passwordNueva"
            label="Contraseña nueva"
            type="password"
            autoComplete="new-password"
            error={errors.passwordNueva?.message}
            ayuda={AYUDA_PASSWORD}
            {...register('passwordNueva')}
          />
          <Campo
            id="confirmacion"
            label="Repetir contraseña nueva"
            type="password"
            autoComplete="new-password"
            error={errors.confirmacion?.message}
            {...register('confirmacion')}
          />
          {errors.root && (
            <p role="alert" className="text-destructive">
              {errors.root.message}
            </p>
          )}
          <Button type="submit" disabled={cambiar.isPending}>
            {cambiar.isPending ? 'Guardando…' : 'Cambiar contraseña'}
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}

export function PerfilPage() {
  const { data: usuario } = useUsuarioActual()
  const perfil = useQuery({
    queryKey: ['perfil'],
    queryFn: async () => (await api.get<Perfil>('/perfil')).data,
  })

  return (
    <div className="mx-auto grid max-w-lg gap-6 p-6">
      <h1 className="text-xl font-medium">Mi perfil</h1>
      {perfil.isPending && <p>Cargando…</p>}
      {perfil.isError && (
        <p role="alert">No pudimos cargar tus datos. Probá recargar la página.</p>
      )}
      {perfil.data && (
        <>
          <DatosPersonales perfil={perfil.data} />
          {perfil.data.esCompartida ? (
            <p className="text-muted-foreground">
              Esta cuenta la comparte todo el personal. Si hay que cambiar la contraseña,
              pedíselo al administrador de la empresa.
            </p>
          ) : (
            <>
              <CambioPassword />
              <VerificacionDosPasos />
            </>
          )}
          {usuario?.negocioId && (
            <Card>
              <CardHeader>
                <CardTitle>Avisos</CardTitle>
                <CardDescription>
                  Elegí qué avisos recibís dentro del sistema y por correo.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Button asChild variant="outline">
                  <Link to="/perfil/avisos">Preferencias de avisos</Link>
                </Button>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  )
}
