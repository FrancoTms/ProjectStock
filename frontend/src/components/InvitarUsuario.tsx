import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { Link } from 'react-router-dom'
import { z } from 'zod'
import { AvisoError, MensajeCampo } from '@/components/AvisosFormulario'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/api'
import {
  correoNoDisponible,
  correoNoEnviado,
  type Invitacion,
  invitacionPendiente,
} from '@/lib/invitaciones'
import { type Rol, usePermisos } from '@/lib/permisos'
import { type SucursalPropia, useMisSucursales } from '@/lib/sucursales'

type InvitarForm = { email: string; rolId: string; sucursalIds: string[] }

const esquema = (roles: Rol[]) =>
  z
    .object({
      email: z.string().trim().toLowerCase().pipe(z.email('Ingresá un correo válido')),
      rolId: z.string().min(1, 'Elegí un rol'),
      sucursalIds: z.array(z.string()),
    })
    .refine(
      ({ rolId, sucursalIds }) =>
        sucursalIds.length > 0 || roles.find((rol) => rol.id === rolId)?.esAdministrador,
      { path: ['sucursalIds'], message: 'Elegí al menos una sucursal' },
    )

const generico = (error: unknown) =>
  correoNoEnviado(error)
    ? 'No pudimos enviar el correo de invitación. Probá de nuevo en unos minutos.'
    : 'No pudimos enviar la invitación.'

// Ya había una invitación para ese correo: se reenvía en vez de crear otra.
function ReenviarPendiente({
  invitacion,
  onReenviada,
}: {
  invitacion: Invitacion
  onReenviada: (invitacion: Invitacion) => void
}) {
  const reenviar = useMutation({
    mutationFn: async () =>
      (await api.post<Invitacion>(`/invitaciones/${invitacion.id}/reenvio`)).data,
    onSuccess: onReenviada,
  })
  const donde = invitacion.rol.esAdministrador
    ? 'todas las sucursales'
    : invitacion.sucursales.map((s) => s.nombre).join(', ')

  return (
    <div role="alert" className="grid justify-items-start gap-2 rounded-lg border p-3 text-sm">
      <p>
        Ya hay una invitación pendiente para <strong>{invitacion.email}</strong> como{' '}
        {invitacion.rol.nombre} ({donde}). Podés reenviarla con esos mismos datos: el enlace anterior
        deja de funcionar.
      </p>
      <Button
        type="button"
        size="sm"
        disabled={reenviar.isPending}
        onClick={() => reenviar.mutate()}
      >
        {reenviar.isPending ? 'Reenviando…' : 'Reenviar invitación'}
      </Button>
      {reenviar.isError && (
        <AvisoError error={reenviar.error} generico={generico(reenviar.error)} />
      )}
    </div>
  )
}

function Formulario({ roles, sucursales }: { roles: Rol[]; sucursales: SucursalPropia[] }) {
  const [enviada, setEnviada] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    reset,
    setError,
    control,
    formState: { errors },
  } = useForm<InvitarForm>({
    resolver: zodResolver(esquema(roles)),
    defaultValues: {
      email: '',
      rolId: '',
      // Con una sola sucursal no hay nada que elegir.
      sucursalIds: sucursales.length === 1 ? [sucursales[0].id] : [],
    },
  })
  const rolId = useWatch({ control, name: 'rolId' })
  const esAdministrador = roles.find((rol) => rol.id === rolId)?.esAdministrador ?? false

  const listo = ({ email }: Invitacion) => {
    setEnviada(email)
    invitar.reset()
    reset()
  }
  const invitar = useMutation({
    mutationFn: async ({ sucursalIds, ...datos }: InvitarForm) =>
      (
        await api.post<Invitacion>('/invitaciones', {
          ...datos,
          ...(esAdministrador ? {} : { sucursalIds }),
        })
      ).data,
    onMutate: () => setEnviada(null),
    onSuccess: listo,
    onError: (error) => {
      if (correoNoDisponible(error)) {
        setError('email', { message: 'Ese correo no está disponible' }, { shouldFocus: true })
      }
    },
  })
  const pendiente = invitacionPendiente(invitar.error)

  return (
    <form
      noValidate
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={handleSubmit((datos) => invitar.mutate(datos))}
    >
      <div className="grid content-start gap-1">
        <Label htmlFor="invitar-email">Correo</Label>
        <Input
          id="invitar-email"
          type="email"
          autoComplete="off"
          aria-invalid={!!errors.email}
          {...register('email')}
        />
        <MensajeCampo error={errors.email?.message} />
      </div>
      <div className="grid content-start gap-1">
        <Label htmlFor="invitar-rol">Rol</Label>
        <select
          id="invitar-rol"
          className="h-8 rounded-lg border border-input bg-background px-2 text-sm"
          aria-invalid={!!errors.rolId}
          {...register('rolId')}
        >
          <option value="">Elegí un rol</option>
          {roles.map((rol) => (
            <option key={rol.id} value={rol.id}>
              {rol.nombre}
            </option>
          ))}
        </select>
        <MensajeCampo error={errors.rolId?.message} />
      </div>
      {esAdministrador ? (
        <p className="text-sm text-muted-foreground sm:col-span-2">
          Los administradores acceden a todas las sucursales.
        </p>
      ) : (
        <fieldset className="flex flex-wrap gap-x-4 gap-y-1 sm:col-span-2">
          <legend className="mb-1 text-sm font-medium">Sucursales</legend>
          {sucursales.map((sucursal) => (
            <label key={sucursal.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" value={sucursal.id} {...register('sucursalIds')} />
              {sucursal.nombre}
            </label>
          ))}
          <div className="w-full">
            <MensajeCampo error={errors.sucursalIds?.message} />
          </div>
        </fieldset>
      )}
      <div>
        <Button type="submit" disabled={invitar.isPending}>
          {invitar.isPending ? 'Enviando…' : 'Enviar invitación'}
        </Button>
      </div>
      <div className="sm:col-span-2">
        {enviada && (
          <p role="status" className="text-muted-foreground">
            Enviamos la invitación a {enviada}. El enlace vence en 72 horas.
          </p>
        )}
        {pendiente && (
          <ReenviarPendiente key={pendiente.id} invitacion={pendiente} onReenviada={listo} />
        )}
        {invitar.isError && !pendiente && !correoNoDisponible(invitar.error) && (
          <AvisoError error={invitar.error} generico={generico(invitar.error)} />
        )}
      </div>
    </form>
  )
}

// Invitar por correo (HU-01-10): la persona define su propia contraseña.
export function InvitarUsuario({ roles }: { roles: Rol[] }) {
  const { data: mios } = usePermisos()
  const sucursales = useMisSucursales()
  const incluida = mios?.plan?.funciones.includes('INVITACIONES') ?? false
  // Los que permite el plan y no tienen más permisos que el propio.
  const asignables = roles.filter(
    (rol) => rol.disponible && rol.permisos.every((permiso) => mios?.permisos.includes(permiso)),
  )

  return (
    <Card>
      <CardHeader>
        <CardTitle>Invitar por correo</CardTitle>
        <CardDescription>
          La persona recibe un enlace para sumarse a la empresa y elegir su propia contraseña.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {!incluida ? (
          <p className="text-muted-foreground">
            Tu plan{mios?.plan ? ` ${mios.plan.nombre}` : ''} no incluye las invitaciones por correo.{' '}
            <Link to="/planes" className="underline">
              Ver planes
            </Link>
          </p>
        ) : sucursales.data ? (
          <Formulario roles={asignables} sucursales={sucursales.data} />
        ) : sucursales.isError ? (
          <p role="alert">No pudimos cargar las sucursales.</p>
        ) : (
          <p>Cargando…</p>
        )}
      </CardContent>
    </Card>
  )
}
