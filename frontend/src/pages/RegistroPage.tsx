import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { useForm } from 'react-hook-form'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/api'
import { AYUDA_PASSWORD, passwordNueva } from '@/lib/password'
import { usePlanes } from '@/lib/planes'
import { borrarSesion, useToken } from '@/lib/sesion'

const registroSchema = z.object({
  nombre: z
    .string()
    .trim()
    .min(1, 'Ingresá tu nombre')
    .max(100, 'El nombre no puede superar los 100 caracteres'),
  email: z.string().trim().toLowerCase().pipe(z.email('Ingresá un correo válido')),
  password: passwordNueva,
})

type RegistroForm = z.infer<typeof registroSchema>

const campos = [
  { name: 'nombre', label: 'Nombre', type: 'text', autoComplete: 'name', ayuda: undefined },
  { name: 'email', label: 'Correo', type: 'email', autoComplete: 'email', ayuda: undefined },
  {
    name: 'password',
    label: 'Contraseña',
    type: 'password',
    autoComplete: 'new-password',
    ayuda: AYUDA_PASSWORD,
  },
] as const

export function RegistroPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const token = useToken()
  // Viene de "Elegir" en la comparación de planes (HU-01-38).
  const codigoPlan = useSearchParams()[0].get('plan')
  const planes = usePlanes()
  const plan = planes.data?.find((p) => p.codigo === codigoPlan)
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<RegistroForm>({
    resolver: zodResolver(registroSchema),
    defaultValues: { nombre: '', email: '', password: '' },
  })

  const registro = useMutation({
    mutationFn: async (datos: RegistroForm) => {
      await api.post('/auth/registro', { ...datos, plan: plan?.codigo })
      // Si había otra cuenta abierta en este navegador, se cierra: si no, el
      // inicio de sesión la retoma en lugar de entrar con la cuenta nueva.
      if (token) {
        await api.post('/auth/logout').catch(() => undefined)
        borrarSesion()
        queryClient.clear()
      }
    },
    onSuccess: () => navigate('/login', { replace: true, state: { registrado: true } }),
    onError: (error) => {
      if (isAxiosError(error) && error.response?.status === 409) {
        setError('email', { message: 'Ya existe una cuenta con ese correo' }, { shouldFocus: true })
      } else {
        setError('root', { message: 'No pudimos crear la cuenta. Probá de nuevo en unos minutos.' })
      }
    },
  })

  return (
    <main className="flex min-h-svh items-center justify-center bg-slate-100 p-6">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>Crear cuenta</CardTitle>
          <CardDescription>
            {plan ? (
              <>
                Plan elegido: <strong className="text-foreground">{plan.nombre}</strong> ·{' '}
                <Link to="/planes" className="underline underline-offset-4">
                  Cambiar
                </Link>
              </>
            ) : (
              <>
                Registrate para empezar a usar StockAI.{' '}
                <Link to="/planes" className="underline underline-offset-4">
                  Ver planes
                </Link>
              </>
            )}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            noValidate
            className="grid gap-4"
            onSubmit={handleSubmit((datos) => registro.mutate(datos))}
          >
            {token && (
              <p role="status" className="rounded-lg bg-muted p-3 text-sm">
                Tenés una sesión abierta en este navegador. Al crear la cuenta nueva se cierra, y
                después ingresás con el correo nuevo.
              </p>
            )}
            {campos.map(({ name, label, type, autoComplete, ayuda }) => {
              const error = errors[name]?.message
              const texto = error ?? ayuda
              return (
                <div key={name} className="grid gap-2">
                  <Label htmlFor={name}>{label}</Label>
                  <Input
                    id={name}
                    type={type}
                    autoComplete={autoComplete}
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
            {errors.root && (
              <p role="alert" className="text-destructive">
                {errors.root.message}
              </p>
            )}
            <Button type="submit" size="lg" disabled={registro.isPending}>
              {registro.isPending ? 'Creando cuenta…' : 'Crear cuenta'}
            </Button>
            <p className="text-center text-muted-foreground">
              ¿Ya tenés cuenta?{' '}
              <Link to="/login" className="text-foreground underline underline-offset-4">
                Iniciar sesión
              </Link>
            </p>
          </form>
        </CardContent>
      </Card>
    </main>
  )
}
