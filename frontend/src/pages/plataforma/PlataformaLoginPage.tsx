import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { useForm } from 'react-hook-form'
import { Navigate } from 'react-router-dom'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  type AdminPlataforma,
  apiPlataforma,
  guardarSesionPlataforma,
  useTokenPlataforma,
} from '@/lib/plataforma'

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email('Ingresá un correo válido')),
  password: z.string().min(1, 'Ingresá tu contraseña'),
})

type LoginForm = z.infer<typeof loginSchema>

// Ingreso del equipo de StockAI (HU-01-35). Los usuarios de las empresas no
// tienen cuenta acá.
export function PlataformaLoginPage() {
  const token = useTokenPlataforma()
  const queryClient = useQueryClient()
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginForm>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  })
  const login = useMutation({
    mutationFn: async (datos: LoginForm) =>
      (await apiPlataforma.post<{ token: string; admin: AdminPlataforma }>('/auth/login', datos))
        .data,
    onSuccess: ({ token, admin }) => {
      queryClient.setQueryData(['plataforma', 'admin'], admin)
      guardarSesionPlataforma(token)
    },
  })

  if (token) return <Navigate to="/plataforma" replace />

  const estado = isAxiosError(login.error) ? login.error.response?.status : undefined
  const mensajeError =
    isAxiosError(login.error) && (estado === 401 || estado === 403)
      ? login.error.response?.data.message
      : 'No pudimos iniciar sesión. Probá de nuevo en unos minutos.'

  return (
    <main className="flex min-h-svh items-center justify-center bg-slate-900 p-6">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>Panel interno de StockAI</CardTitle>
          <CardDescription>Acceso solo para el equipo de StockAI.</CardDescription>
        </CardHeader>
        <CardContent>
          <form
            noValidate
            className="grid gap-4"
            onSubmit={handleSubmit((datos) => login.mutate(datos))}
          >
            <div className="grid gap-2">
              <Label htmlFor="email">Correo</Label>
              <Input
                id="email"
                type="email"
                autoComplete="username"
                aria-invalid={!!errors.email}
                {...register('email')}
              />
              {errors.email && <p className="text-destructive">{errors.email.message}</p>}
            </div>
            <div className="grid gap-2">
              <Label htmlFor="password">Contraseña</Label>
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                aria-invalid={!!errors.password}
                {...register('password')}
              />
              {errors.password && <p className="text-destructive">{errors.password.message}</p>}
            </div>
            {login.isError && (
              <p role="alert" className="text-destructive">
                {mensajeError}
              </p>
            )}
            <Button type="submit" size="lg" disabled={login.isPending}>
              {login.isPending ? 'Ingresando…' : 'Ingresar'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  )
}
