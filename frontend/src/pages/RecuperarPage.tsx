import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { Link } from 'react-router-dom'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/api'

const recuperarSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email('Ingresá un correo válido')),
})

type RecuperarForm = z.infer<typeof recuperarSchema>

export function RecuperarPage() {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<RecuperarForm>({
    resolver: zodResolver(recuperarSchema),
    defaultValues: { email: '' },
  })

  const recuperar = useMutation({
    mutationFn: (datos: RecuperarForm) => api.post('/auth/recuperacion', datos),
  })

  const error = errors.email?.message

  return (
    <main className="flex min-h-svh items-center justify-center bg-slate-100 p-6">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>Olvidé mi contraseña</CardTitle>
          <CardDescription>
            Ingresá tu correo y te enviamos un enlace para elegir una nueva.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            noValidate
            className="grid gap-4"
            onSubmit={handleSubmit((datos) => recuperar.mutate(datos))}
          >
            {recuperar.isSuccess && (
              <p role="status" className="rounded-lg bg-green-50 p-3 text-green-800">
                Si hay una cuenta con ese correo, vas a recibir un enlace que vence en 30 minutos.
                Revisá también el correo no deseado.
              </p>
            )}
            <div className="grid gap-2">
              <Label htmlFor="email">Correo</Label>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                aria-invalid={!!error}
                aria-describedby={error ? 'email-texto' : undefined}
                {...register('email')}
              />
              {error && (
                <p id="email-texto" className="text-destructive">
                  {error}
                </p>
              )}
            </div>
            {recuperar.isError && (
              <p role="alert" className="text-destructive">
                No pudimos procesar el pedido. Probá de nuevo en unos minutos.
              </p>
            )}
            <Button type="submit" size="lg" disabled={recuperar.isPending}>
              {recuperar.isPending ? 'Enviando…' : 'Enviar enlace'}
            </Button>
            <p className="text-center">
              <Link to="/login" className="underline underline-offset-4">
                Volver al inicio de sesión
              </Link>
            </p>
          </form>
        </CardContent>
      </Card>
    </main>
  )
}
