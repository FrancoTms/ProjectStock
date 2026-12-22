import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { useForm } from 'react-hook-form'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/api'
import { AYUDA_PASSWORD, passwordNueva } from '@/lib/password'
import { borrarSesion } from '@/lib/sesion'

const restablecerSchema = z
  .object({
    password: passwordNueva,
    confirmacion: z.string().min(1, 'Repetí la contraseña'),
  })
  .refine(({ password, confirmacion }) => password === confirmacion, {
    path: ['confirmacion'],
    message: 'Las contraseñas no coinciden',
    // Avisa también cuando la contraseña todavía no cumple la política.
    when: ({ value }) => !!(value as RestablecerForm).confirmacion,
  })

type RestablecerForm = { password: string; confirmacion: string }

const campos = [
  { name: 'password', label: 'Contraseña nueva', ayuda: AYUDA_PASSWORD },
  { name: 'confirmacion', label: 'Repetir contraseña', ayuda: undefined },
] as const

export function RestablecerPage() {
  const navigate = useNavigate()
  const token = useLocation().hash.slice(1)
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<RestablecerForm>({
    resolver: zodResolver(restablecerSchema),
    defaultValues: { password: '', confirmacion: '' },
  })

  const restablecer = useMutation({
    mutationFn: ({ password }: RestablecerForm) =>
      api.post('/auth/restablecimiento', { token, password }),
    onSuccess: () => {
      // El servidor ya cerró todas las sesiones, incluida la de este navegador.
      borrarSesion()
      return navigate('/login', { replace: true, state: { restablecida: true } })
    },
  })

  const enlaceInvalido =
    !token || (isAxiosError(restablecer.error) && restablecer.error.response?.status === 410)

  return (
    <main className="flex min-h-svh items-center justify-center bg-slate-100 p-6">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>Restablecer contraseña</CardTitle>
          {!enlaceInvalido && (
            <CardDescription>Elegí una contraseña nueva para tu cuenta.</CardDescription>
          )}
        </CardHeader>
        <CardContent>
          {enlaceInvalido ? (
            <div className="grid gap-4">
              <p role="alert" className="text-destructive">
                El enlace no es válido, venció o ya se usó.
              </p>
              <Button asChild size="lg">
                <Link to="/recuperar">Pedir un enlace nuevo</Link>
              </Button>
            </div>
          ) : (
            <form
              noValidate
              className="grid gap-4"
              onSubmit={handleSubmit((datos) => restablecer.mutate(datos))}
            >
              {campos.map(({ name, label, ayuda }) => {
                const error = errors[name]?.message
                const texto = error ?? ayuda
                return (
                  <div key={name} className="grid gap-2">
                    <Label htmlFor={name}>{label}</Label>
                    <Input
                      id={name}
                      type="password"
                      autoComplete="new-password"
                      aria-invalid={!!error}
                      aria-describedby={texto ? `${name}-texto` : undefined}
                      {...register(name)}
                    />
                    {texto && (
                      <p
                        id={`${name}-texto`}
                        className={error ? 'text-destructive' : 'text-muted-foreground'}
                      >
                        {texto}
                      </p>
                    )}
                  </div>
                )
              })}
              {restablecer.isError && (
                <p role="alert" className="text-destructive">
                  No pudimos cambiar la contraseña. Probá de nuevo en unos minutos.
                </p>
              )}
              <Button type="submit" size="lg" disabled={restablecer.isPending}>
                {restablecer.isPending ? 'Guardando…' : 'Guardar contraseña'}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </main>
  )
}
