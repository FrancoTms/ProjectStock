import { zodResolver } from '@hookform/resolvers/zod'
import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { z } from 'zod'
import { AvisoError, MensajeCampo } from '@/components/AvisosFormulario'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/api'
import { cuentaExistente, type InvitacionRecibida } from '@/lib/invitaciones'
import { AYUDA_PASSWORD, passwordNueva } from '@/lib/password'
import { mensajeDeError } from '@/lib/permisos'
import { borrarSesion, guardarSesion, useToken } from '@/lib/sesion'
import { useUsuarioActual } from '@/lib/usuario'

const ERROR_GENERICO = 'No pudimos aceptar la invitación. Probá de nuevo en unos minutos.'

// Descarta lo que quedó en memoria de la cuenta anterior o sin empresa. La
// invitación no: al borrarla se volvería a consultar, y ya figura como usada.
const olvidarCuentaAnterior = (queryClient: QueryClient) =>
  queryClient.removeQueries({ predicate: ({ queryKey }) => queryKey[0] !== 'invitacion' })

export function AceptarInvitacionPage() {
  const enlace = useLocation().hash.slice(1)
  const haySesion = !!useToken()
  const consulta = useQuery({
    queryKey: ['invitacion', enlace],
    queryFn: async () =>
      (await api.post<InvitacionRecibida>('/invitaciones/consulta', { token: enlace })).data,
    enabled: !!enlace,
    // Un enlace vencido o usado no se arregla reintentando.
    retry: false,
    refetchOnWindowFocus: false,
    gcTime: 0,
  })
  const invitacion = consulta.data

  if (!enlace || consulta.isError) {
    return (
      <Marco titulo="No se puede aceptar la invitación">
        <div className="grid gap-4">
          <p role="alert" className="text-destructive">
            {enlace
              ? mensajeDeError(
                  consulta.error,
                  'No pudimos abrir la invitación. Probá de nuevo en unos minutos.',
                )
              : 'El enlace está incompleto. Abrilo de nuevo desde el correo que recibiste.'}
          </p>
          <Button asChild size="lg" variant="outline">
            <Link to={haySesion ? '/panel' : '/login'}>
              {haySesion ? 'Ir al panel' : 'Iniciar sesión'}
            </Link>
          </Button>
        </div>
      </Marco>
    )
  }
  if (!invitacion) return <p className="p-6">Cargando…</p>

  return (
    <Marco
      titulo={`Sumate a ${invitacion.empresa}`}
      descripcion="Te invitaron a trabajar en StockAI."
    >
      <div className="grid gap-5">
        <Detalle invitacion={invitacion} />
        {!invitacion.tieneCuenta ? (
          <CrearCuenta
            enlace={enlace}
            email={invitacion.email}
            haySesion={haySesion}
            alExistirCuenta={() => void consulta.refetch()}
          />
        ) : haySesion ? (
          <AceptarConSesion enlace={enlace} email={invitacion.email} />
        ) : (
          <IrAIniciarSesion enlace={enlace} email={invitacion.email} />
        )}
      </div>
    </Marco>
  )
}

function Marco({
  titulo,
  descripcion,
  children,
}: {
  titulo: string
  descripcion?: string
  children: ReactNode
}) {
  return (
    <main className="flex min-h-svh items-center justify-center bg-slate-100 p-6">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="wrap-break-word">{titulo}</CardTitle>
          {descripcion && <CardDescription>{descripcion}</CardDescription>}
        </CardHeader>
        <CardContent>{children}</CardContent>
      </Card>
    </main>
  )
}

function Detalle({ invitacion: { rol, sucursales } }: { invitacion: InvitacionRecibida }) {
  const datos = [
    ['Rol', rol.nombre],
    ['Sucursales', rol.esAdministrador ? 'Todas' : sucursales.map((s) => s.nombre).join(', ')],
  ]
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-lg bg-muted p-3 text-sm">
      {datos.map(([titulo, valor]) => (
        <div key={titulo} className="contents">
          <dt className="text-muted-foreground">{titulo}</dt>
          <dd className="min-w-0 wrap-break-word">{valor}</dd>
        </div>
      ))}
    </dl>
  )
}

const cuentaSchema = z.object({
  nombre: z
    .string()
    .trim()
    .min(1, 'Ingresá tu nombre')
    .max(100, 'El nombre no puede superar los 100 caracteres'),
  password: passwordNueva,
})

type CuentaForm = z.infer<typeof cuentaSchema>

const campos = [
  { name: 'nombre', label: 'Nombre', type: 'text', autoComplete: 'name', ayuda: undefined },
  {
    name: 'password',
    label: 'Contraseña',
    type: 'password',
    autoComplete: 'new-password',
    ayuda: AYUDA_PASSWORD,
  },
] as const

function CrearCuenta({
  enlace,
  email,
  haySesion,
  alExistirCuenta,
}: {
  enlace: string
  email: string
  haySesion: boolean
  alExistirCuenta: () => void
}) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<CuentaForm>({
    resolver: zodResolver(cuentaSchema),
    defaultValues: { nombre: '', password: '' },
  })
  const crear = useMutation({
    mutationFn: async (datos: CuentaForm) => {
      const { data } = await api.post<{ token: string }>('/invitaciones/aceptacion/cuenta-nueva', {
        token: enlace,
        ...datos,
      })
      // La sesión que estaba abierta en este navegador era de otra cuenta.
      if (haySesion) await api.post('/auth/logout').catch(() => undefined)
      return data.token
    },
    onSuccess: (token) => {
      olvidarCuentaAnterior(queryClient)
      guardarSesion(token)
      return navigate('/panel', { replace: true })
    },
    onError: (error) => {
      if (cuentaExistente(error)) alExistirCuenta()
    },
  })

  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={handleSubmit((datos) => crear.mutate(datos))}
    >
      {haySesion && (
        <p role="status" className="rounded-lg bg-muted p-3 text-sm">
          Tenés una sesión abierta con otra cuenta en este navegador. Al aceptar se cierra y entrás
          con la nueva.
        </p>
      )}
      <div className="grid gap-2">
        <Label htmlFor="email">Correo</Label>
        <Input
          id="email"
          type="email"
          autoComplete="username"
          readOnly
          value={email}
          aria-describedby="email-texto"
          className="bg-muted text-muted-foreground"
        />
        <p id="email-texto" className="text-sm text-muted-foreground">
          Es el correo de la invitación y no se puede cambiar.
        </p>
      </div>
      {campos.map(({ name, label, type, autoComplete, ayuda }) => {
        const error = errors[name]?.message
        return (
          <div key={name} className="grid gap-2">
            <Label htmlFor={name}>{label}</Label>
            <Input
              id={name}
              type={type}
              autoComplete={autoComplete}
              aria-invalid={!!error}
              aria-describedby={error || ayuda ? `${name}-texto` : undefined}
              {...register(name)}
            />
            {(error || ayuda) && (
              <div id={`${name}-texto`}>
                <MensajeCampo error={error} ayuda={ayuda} />
              </div>
            )}
          </div>
        )
      })}
      {crear.isError && <AvisoError error={crear.error} generico={ERROR_GENERICO} />}
      <Button type="submit" size="lg" disabled={crear.isPending}>
        {crear.isPending ? 'Creando cuenta…' : 'Crear cuenta y entrar'}
      </Button>
    </form>
  )
}

function AceptarConSesion({ enlace, email }: { enlace: string; email: string }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const usuario = useUsuarioActual()
  const aceptar = useMutation({
    mutationFn: () => api.post('/invitaciones/aceptacion', { token: enlace }),
    onSuccess: () => {
      olvidarCuentaAnterior(queryClient)
      return navigate('/panel', { replace: true })
    },
  })

  if (usuario.isPending) return <p>Cargando…</p>
  if (usuario.isError) return <p role="alert">No pudimos cargar tu cuenta. Recargá la página.</p>
  if (usuario.data.email !== email) {
    return <IrAIniciarSesion enlace={enlace} email={email} sesionDe={usuario.data.email} />
  }
  return (
    <div className="grid gap-4">
      <p>
        Vas a entrar con tu cuenta <strong className="wrap-break-word">{email}</strong>.
      </p>
      {aceptar.isError && <AvisoError error={aceptar.error} generico={ERROR_GENERICO} />}
      <Button size="lg" disabled={aceptar.isPending} onClick={() => aceptar.mutate()}>
        {aceptar.isPending ? 'Aceptando…' : 'Aceptar invitación'}
      </Button>
    </div>
  )
}

function IrAIniciarSesion({
  enlace,
  email,
  sesionDe,
}: {
  enlace: string
  email: string
  sesionDe?: string
}) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const continuar = useMutation({
    mutationFn: async () => {
      if (!sesionDe) return
      await api.post('/auth/logout').catch(() => undefined)
      borrarSesion()
      olvidarCuentaAnterior(queryClient)
    },
    onSuccess: () =>
      navigate('/login', { state: { email, volverA: `/invitacion#${enlace}` } }),
  })
  return (
    <div className="grid gap-4">
      <p>
        Ya tenés una cuenta con <strong className="wrap-break-word">{email}</strong>. Iniciá sesión
        con ella para aceptar la invitación.
      </p>
      {sesionDe && (
        <p role="status" className="rounded-lg bg-muted p-3 text-sm wrap-break-word">
          Ahora estás con la cuenta {sesionDe}, que se va a cerrar.
        </p>
      )}
      <Button size="lg" disabled={continuar.isPending} onClick={() => continuar.mutate()}>
        {sesionDe ? 'Cambiar de cuenta' : 'Iniciar sesión'}
      </Button>
    </div>
  )
}
