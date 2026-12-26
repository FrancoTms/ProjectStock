import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { z } from 'zod'
import { CodigoIngreso } from '@/components/CodigoIngreso'
import { EnlacesSoporte } from '@/components/EnlacesSoporte'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/api'
import { guardarSesion, type Usuario, useSesionExpirada, useToken } from '@/lib/sesion'

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email('Ingresá un correo válido')),
  password: z.string().min(1, 'Ingresá tu contraseña'),
})

type LoginForm = z.infer<typeof loginSchema>

const campos = [
  { name: 'email', label: 'Correo', type: 'email', autoComplete: 'email' },
  { name: 'password', label: 'Contraseña', type: 'password', autoComplete: 'current-password' },
] as const

const codigoDe = (error: unknown) =>
  isAxiosError<{ codigo?: string }>(error) ? error.response?.data?.codigo : undefined

export function LoginPage() {
  const { state } = useLocation()
  const aviso = state?.registrado
    ? 'Tu cuenta se creó correctamente. Te enviamos un enlace para verificar tu correo. Ya podés iniciar sesión.'
    : state?.restablecida && 'Tu contraseña se cambió correctamente. Ya podés iniciar sesión.'
  const token = useToken()
  const expirada = useSesionExpirada()
  const queryClient = useQueryClient()
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginForm>({
    resolver: zodResolver(loginSchema),
    // Quien viene de una invitación entra con el correo invitado y después vuelve
    // a aceptarla (HU-01-11).
    defaultValues: { email: state?.email ?? '', password: '' },
  })

  // Con la verificación en dos pasos, la contraseña ya aceptada se guarda en
  // memoria y se vuelve a mandar junto con el código (HU-01-16).
  const [pendiente, setPendiente] = useState<LoginForm | null>(null)

  const login = useMutation({
    mutationFn: async (datos: LoginForm & { codigo?: string }) =>
      (await api.post<{ token: string; usuario: Usuario }>('/auth/login', datos)).data,
    onSuccess: ({ token, usuario }) => {
      // Descarta lo que haya quedado en memoria de una sesión anterior.
      queryClient.clear()
      queryClient.setQueryData(['usuario'], usuario)
      guardarSesion(token)
    },
    onError: (error, { email, password }) => {
      if (codigoDe(error) === 'CODIGO_REQUERIDO') setPendiente({ email, password })
    },
  })

  if (token) return <Navigate to={state?.volverA ?? '/panel'} replace />

  const estado = isAxiosError(login.error) ? login.error.response?.status : undefined
  const mensajeError =
    isAxiosError(login.error) && (estado === 401 || estado === 403)
      ? login.error.response?.data.message
      : 'No pudimos iniciar sesión. Probá de nuevo en unos minutos.'

  if (pendiente) {
    return (
      <main className="flex min-h-svh items-center justify-center bg-slate-100 p-6">
        <Card className="w-full max-w-sm">
          <CardHeader>
            <CardTitle>Verificación en dos pasos</CardTitle>
            <CardDescription className="wrap-anywhere">
              Falta un paso para entrar con {pendiente.email}.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <CodigoIngreso
              error={
                login.isError && codigoDe(login.error) !== 'CODIGO_REQUERIDO'
                  ? mensajeError
                  : undefined
              }
              enviando={login.isPending}
              onEnviar={(codigo) => login.mutate({ ...pendiente, codigo })}
              onVolver={() => {
                setPendiente(null)
                login.reset()
              }}
            />
          </CardContent>
        </Card>
      </main>
    )
  }

  return (
    <main className="flex min-h-svh items-center justify-center bg-slate-100 p-6">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>Iniciar sesión</CardTitle>
          <CardDescription>Ingresá con tu correo y contraseña.</CardDescription>
        </CardHeader>
        <CardContent>
          <form
            noValidate
            className="grid gap-4"
            onSubmit={handleSubmit((datos) => login.mutate(datos))}
          >
            {expirada ? (
              <p role="status" className="rounded-lg bg-amber-50 p-3 text-amber-900">
                Tu sesión expiró o se cerró desde otro dispositivo. Volvé a iniciar sesión para
                continuar.
              </p>
            ) : (
              aviso && (
                <p role="status" className="rounded-lg bg-green-50 p-3 text-green-800">
                  {aviso}
                </p>
              )
            )}
            {campos.map(({ name, label, type, autoComplete }) => {
              const error = errors[name]?.message
              return (
                <div key={name} className="grid gap-2">
                  <Label htmlFor={name}>{label}</Label>
                  <Input
                    id={name}
                    type={type}
                    autoComplete={autoComplete}
                    aria-invalid={!!error}
                    aria-describedby={error ? `${name}-texto` : undefined}
                    {...register(name)}
                  />
                  {error && (
                    <p id={`${name}-texto`} className="text-destructive">
                      {error}
                    </p>
                  )}
                </div>
              )
            })}
            {login.isError && (
              <p role="alert" className="text-destructive">
                {mensajeError}
                {codigoDe(login.error) === 'EMPRESA_DE_BAJA' && (
                  <span className="block wrap-anywhere">
                    Escribinos <EnlacesSoporte />.
                  </span>
                )}
              </p>
            )}
            <Button type="submit" size="lg" disabled={login.isPending}>
              {login.isPending ? 'Ingresando…' : 'Iniciar sesión'}
            </Button>
            <p className="text-center">
              <Link to="/recuperar" className="underline underline-offset-4">
                ¿Olvidaste tu contraseña?
              </Link>
            </p>
            <p className="text-center text-muted-foreground">
              ¿No tenés cuenta?{' '}
              <Link to="/registro" className="text-foreground underline underline-offset-4">
                Crear cuenta
              </Link>
            </p>
          </form>
        </CardContent>
      </Card>
    </main>
  )
}
