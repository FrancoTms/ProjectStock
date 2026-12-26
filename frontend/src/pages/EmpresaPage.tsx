import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Building2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { BajaEmpresa } from '@/components/BajaEmpresa'
import { PreferenciasEmpresa } from '@/components/PreferenciasEmpresa'
import { TransferirTitularidad } from '@/components/TransferirTitularidad'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/api'
import { esCuitValido } from '@/lib/cuit'
import {
  CONDICIONES_IVA,
  type CondicionIva,
  type DatosEmpresa,
  useDatosEmpresa,
  useLogoEmpresa,
} from '@/lib/empresa'
import { mensajeDeError } from '@/lib/permisos'
import { Aviso, Campo } from '@/pages/PerfilPage'

const LOGO_MAXIMO = 1024 * 1024
const TIPOS_LOGO = ['image/png', 'image/jpeg', 'image/webp']

const opcional = (max: number, mensaje: string) => z.string().trim().max(max, mensaje)

const datosSchema = z.object({
  nombre: z
    .string()
    .trim()
    .min(1, 'Ingresá el nombre de la empresa')
    .max(100, 'El nombre no puede superar los 100 caracteres'),
  razonSocial: opcional(150, 'La razón social no puede superar los 150 caracteres'),
  cuit: z
    .string()
    .trim()
    .refine(
      (cuit) => !cuit || esCuitValido(cuit),
      'El CUIT no es válido: revisá los 11 números y el dígito verificador',
    ),
  condicionIva: z.enum(['', ...(Object.keys(CONDICIONES_IVA) as CondicionIva[])]),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .refine((email) => !email || z.email().safeParse(email).success, 'Ingresá un correo válido'),
  telefono: z
    .string()
    .trim()
    .refine(
      (telefono) => !telefono || /^\+?[\d\s()-]{6,30}$/.test(telefono),
      'El teléfono solo puede tener números, espacios, +, - y paréntesis',
    ),
})

type DatosForm = z.infer<typeof datosSchema>

const aFormulario = (datos: DatosEmpresa): DatosForm => ({
  nombre: datos.nombre,
  razonSocial: datos.razonSocial ?? '',
  cuit: datos.cuit ?? '',
  condicionIva: datos.condicionIva ?? '',
  email: datos.email ?? '',
  telefono: datos.telefono ?? '',
})

function Datos({ datos }: { datos: DatosEmpresa }) {
  const queryClient = useQueryClient()
  const [guardado, setGuardado] = useState(false)
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isDirty },
  } = useForm<DatosForm>({ resolver: zodResolver(datosSchema), defaultValues: aFormulario(datos) })

  const guardar = useMutation({
    // Lo vacío se manda vacío: el backend lo borra.
    mutationFn: async (form: DatosForm) =>
      (await api.patch<DatosEmpresa>('/empresas/actual', form)).data,
    onMutate: () => setGuardado(false),
    onSuccess: (nuevos) => {
      queryClient.setQueryData(['empresa', 'datos'], nuevos)
      // La barra superior y el panel muestran el nombre.
      void queryClient.invalidateQueries({ queryKey: ['empresa'], exact: true })
      reset(aFormulario(nuevos))
      setGuardado(true)
    },
    onError: (error) =>
      setError('root', {
        message: mensajeDeError(error, 'No pudimos guardar los cambios. Probá de nuevo en unos minutos.'),
      }),
  })

  return (
    <Card>
      <CardHeader>
        <CardTitle>Datos de la empresa</CardTitle>
        <CardDescription>
          Solo el nombre es obligatorio. Razón social, CUIT y condición frente al IVA se van a
          pedir para facturar.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          noValidate
          className="grid gap-4"
          onSubmit={handleSubmit((form) => guardar.mutate(form))}
        >
          {guardado && <Aviso>Guardamos los datos de la empresa.</Aviso>}
          <Campo
            id="nombre"
            label="Nombre"
            autoComplete="organization"
            error={errors.nombre?.message}
            {...register('nombre')}
          />
          <Campo
            id="razonSocial"
            label="Razón social (opcional)"
            error={errors.razonSocial?.message}
            {...register('razonSocial')}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo
              id="cuit"
              label="CUIT (opcional)"
              inputMode="numeric"
              placeholder="30-12345678-9"
              error={errors.cuit?.message}
              {...register('cuit')}
            />
            <div className="grid gap-2">
              <Label htmlFor="condicionIva">Condición frente al IVA (opcional)</Label>
              <select
                id="condicionIva"
                className="h-8 rounded-lg border border-input bg-background px-2 text-sm"
                {...register('condicionIva')}
              >
                <option value="">Sin definir</option>
                {Object.entries(CONDICIONES_IVA).map(([valor, texto]) => (
                  <option key={valor} value={valor}>
                    {texto}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo
              id="email"
              label="Correo (opcional)"
              type="email"
              autoComplete="email"
              error={errors.email?.message}
              {...register('email')}
            />
            <Campo
              id="telefono"
              label="Teléfono (opcional)"
              type="tel"
              autoComplete="tel"
              error={errors.telefono?.message}
              {...register('telefono')}
            />
          </div>
          {errors.root && (
            <p role="alert" className="text-destructive">
              {errors.root.message}
            </p>
          )}
          <div>
            <Button type="submit" disabled={!isDirty || guardar.isPending}>
              {guardar.isPending ? 'Guardando…' : 'Guardar cambios'}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}

function Logo() {
  const queryClient = useQueryClient()
  const logo = useLogoEmpresa()
  const entrada = useRef<HTMLInputElement>(null)
  const [error, setError] = useState<string | null>(null)

  const listo = () => {
    setError(null)
    void queryClient.invalidateQueries({ queryKey: ['empresa', 'logo'] })
  }
  const fallo = (e: unknown) =>
    setError(mensajeDeError(e, 'No pudimos guardar el logo. Probá de nuevo en unos minutos.'))

  const subir = useMutation({
    mutationFn: async (archivo: File) => {
      const datos = new FormData()
      datos.append('logo', archivo)
      await api.put('/empresas/actual/logo', datos)
    },
    onSuccess: listo,
    onError: fallo,
  })
  const quitar = useMutation({
    mutationFn: () => api.delete('/empresas/actual/logo'),
    onSuccess: listo,
    onError: fallo,
  })

  const elegir = (archivo: File | undefined) => {
    if (entrada.current) entrada.current.value = ''
    if (!archivo) return
    if (!TIPOS_LOGO.includes(archivo.type)) {
      setError('El logo tiene que ser PNG, JPG o WebP')
    } else if (archivo.size > LOGO_MAXIMO) {
      setError('El logo no puede pesar más de 1 MB')
    } else {
      subir.mutate(archivo)
    }
  }
  const ocupado = subir.isPending || quitar.isPending

  return (
    <Card>
      <CardHeader>
        <CardTitle>Logo</CardTitle>
        <CardDescription>PNG, JPG o WebP de hasta 1 MB. Se ve en la barra superior.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-4">
        <div className="grid size-20 place-content-center overflow-hidden rounded-lg border bg-muted">
          {logo.data ? (
            <img src={logo.data} alt="Logo de la empresa" className="size-full object-contain" />
          ) : (
            <Building2 className="size-8 text-muted-foreground" aria-hidden />
          )}
        </div>
        <div className="grid gap-2">
          <div className="flex flex-wrap gap-2">
            <input
              ref={entrada}
              id="logo"
              type="file"
              accept={TIPOS_LOGO.join(',')}
              className="sr-only"
              onChange={(e) => elegir(e.target.files?.[0])}
            />
            <Button variant="outline" disabled={ocupado} onClick={() => entrada.current?.click()}>
              {subir.isPending ? 'Subiendo…' : logo.data ? 'Cambiar logo' : 'Subir logo'}
            </Button>
            {logo.data && (
              <Button variant="ghost" disabled={ocupado} onClick={() => quitar.mutate()}>
                Quitar
              </Button>
            )}
          </div>
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

export function EmpresaPage() {
  const datos = useDatosEmpresa()
  return (
    <div className="mx-auto grid max-w-2xl gap-6 p-6">
      <h1 className="text-xl font-medium">Empresa</h1>
      {datos.isPending && <p>Cargando…</p>}
      {datos.isError && (
        <p role="alert">{mensajeDeError(datos.error, 'No pudimos cargar los datos de la empresa.')}</p>
      )}
      {datos.data && (
        <>
          <Datos datos={datos.data} />
          <PreferenciasEmpresa />
          <Logo />
          <TransferirTitularidad />
          <BajaEmpresa empresa={datos.data.nombre} />
        </>
      )}
    </div>
  )
}
