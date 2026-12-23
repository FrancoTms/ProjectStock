import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { z } from 'zod'
import { AvisoVerificacion } from '@/components/AvisoVerificacion'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/api'
import type { Empresa } from '@/lib/empresa'
import { formatearPrecio, usePlanElegido, usePlanes } from '@/lib/planes'
import type { Usuario } from '@/lib/sesion'

const empresaSchema = z.object({
  nombre: z
    .string()
    .trim()
    .min(1, 'Ingresá el nombre de la empresa')
    .max(100, 'El nombre no puede superar los 100 caracteres'),
  plan: z.string().min(1, 'Elegí un plan'),
})

type EmpresaForm = z.infer<typeof empresaSchema>

export function CrearEmpresaPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const usuario = useQuery({
    queryKey: ['usuario'],
    queryFn: async () => (await api.get<Usuario>('/auth/me')).data,
  })
  const planes = usePlanes()
  const elegido = usePlanElegido()
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    getValues,
    formState: { errors },
  } = useForm<EmpresaForm>({
    resolver: zodResolver(empresaSchema),
    defaultValues: { nombre: '', plan: '' },
  })

  // Preselecciona el plan que eligió al registrarse.
  const codigoElegido = elegido.data?.plan?.codigo
  useEffect(() => {
    if (codigoElegido && !getValues('plan')) setValue('plan', codigoElegido)
  }, [codigoElegido, getValues, setValue])

  const crear = useMutation({
    mutationFn: async (datos: EmpresaForm) => (await api.post<Empresa>('/empresas', datos)).data,
    onSuccess: (empresa) => {
      queryClient.setQueryData(['empresa'], empresa)
      void queryClient.invalidateQueries({ queryKey: ['usuario'] })
      // Ahora es Dueño: tiene todos los permisos.
      void queryClient.invalidateQueries({ queryKey: ['permisos'] })
      return navigate('/panel', { replace: true })
    },
    onError: (error) => {
      const estado = isAxiosError(error) ? error.response?.status : undefined
      if (isAxiosError(error) && error.response?.data?.codigo === 'CORREO_SIN_VERIFICAR') {
        // Al actualizar el usuario se muestra el aviso en lugar del formulario.
        void queryClient.invalidateQueries({ queryKey: ['usuario'] })
      } else if (estado === 409) {
        void queryClient.invalidateQueries({ queryKey: ['usuario'] })
        setError('root', { message: 'Ya pertenecés a una empresa: no podés crear otra.' })
      } else {
        setError('root', { message: 'No pudimos crear la empresa. Probá de nuevo en unos minutos.' })
      }
    },
  })

  if (usuario.data?.negocioId) return <Navigate to="/panel" replace />
  if (usuario.data && !usuario.data.emailVerificado) {
    return (
      <main className="flex min-h-svh items-center justify-center bg-slate-100 p-6">
        <Card className="w-full max-w-lg">
          <CardHeader>
            <CardTitle>Crear tu empresa</CardTitle>
          </CardHeader>
          <CardContent className="grid justify-items-start gap-4">
            <AvisoVerificacion usuario={usuario.data} />
            <Button variant="ghost" size="lg" asChild>
              <Link to="/panel">Volver al panel</Link>
            </Button>
          </CardContent>
        </Card>
      </main>
    )
  }

  return (
    <main className="flex min-h-svh items-center justify-center bg-slate-100 p-6">
      <Card className="w-full max-w-lg">
        <CardHeader>
          <CardTitle>Crear tu empresa</CardTitle>
          <CardDescription>
            Vas a quedar como Dueño, con una sucursal principal que después podés renombrar.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            noValidate
            className="grid gap-5"
            onSubmit={handleSubmit((datos) => crear.mutate(datos))}
          >
            <div className="grid gap-2">
              <Label htmlFor="nombre">Nombre de la empresa</Label>
              <Input
                id="nombre"
                autoComplete="organization"
                aria-invalid={!!errors.nombre}
                aria-describedby={errors.nombre ? 'nombre-texto' : undefined}
                {...register('nombre')}
              />
              {errors.nombre && (
                <p id="nombre-texto" className="text-destructive">
                  {errors.nombre.message}
                </p>
              )}
            </div>

            <fieldset className="grid gap-2">
              <legend className="mb-2 font-medium">Plan</legend>
              {planes.isPending && <p>Cargando planes…</p>}
              {planes.isError && <p role="alert">No pudimos cargar los planes.</p>}
              {planes.data?.map((plan) => (
                <label
                  key={plan.codigo}
                  className="flex cursor-pointer gap-3 rounded-lg border p-3 has-checked:border-primary has-checked:bg-slate-50"
                >
                  <input type="radio" value={plan.codigo} className="mt-1" {...register('plan')} />
                  <span className="grid gap-0.5">
                    <span className="font-medium">
                      {plan.nombre} · {formatearPrecio(plan.precioMensual)}
                    </span>
                    <span className="text-muted-foreground">{plan.usuariosDescripcion}</span>
                  </span>
                </label>
              ))}
              {errors.plan && <p className="text-destructive">{errors.plan.message}</p>}
              <p className="text-muted-foreground">
                La empresa empieza con el plan Básico. Si elegís uno superior, queda solicitado
                hasta que StockAI lo active.{' '}
                <Link to="/planes" className="text-foreground underline underline-offset-4">
                  Ver la comparación completa
                </Link>
              </p>
            </fieldset>

            {errors.root && (
              <p role="alert" className="text-destructive">
                {errors.root.message}
              </p>
            )}
            <div className="flex gap-2">
              <Button type="submit" size="lg" disabled={crear.isPending}>
                {crear.isPending ? 'Creando…' : 'Crear empresa'}
              </Button>
              <Button variant="ghost" size="lg" asChild>
                <Link to="/panel">Cancelar</Link>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </main>
  )
}
