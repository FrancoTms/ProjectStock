import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { Fragment, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link } from 'react-router-dom'
import { z } from 'zod'
import { AvisoError, MensajeCampo } from '@/components/AvisosFormulario'
import { GestionRoles } from '@/components/GestionRoles'
import { InvitacionesEnviadas } from '@/components/InvitacionesEnviadas'
import { InvitarUsuario } from '@/components/InvitarUsuario'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/api'
import { useEmpresaActual } from '@/lib/empresa'
import { AYUDA_PASSWORD, passwordNueva } from '@/lib/password'
import {
  esRechazoDelPlan,
  mensajeDeError,
  noSuperaA,
  type Rol,
  type UsuarioDeEmpresa,
  useCatalogoPermisos,
  usePermisos,
  useRoles,
  useUsuarios,
} from '@/lib/permisos'
import type { Usuario } from '@/lib/sesion'
import { type SucursalPropia, useMisSucursales } from '@/lib/sucursales'

type Aviso = { tipo: 'ok' | 'error'; texto: string; plan?: boolean }

function SelectorRol({
  usuario,
  roles,
  onAviso,
}: {
  usuario: UsuarioDeEmpresa
  roles: Rol[]
  onAviso: (aviso: Aviso) => void
}) {
  const queryClient = useQueryClient()
  const cambiar = useMutation({
    mutationFn: async (rolId: string) =>
      (await api.patch<UsuarioDeEmpresa>(`/usuarios/${usuario.id}/rol`, { rolId })).data,
    onSuccess: (actualizado) => {
      onAviso({ tipo: 'ok', texto: `${actualizado.nombre} ahora es ${actualizado.rol?.nombre}.` })
      refrescar(queryClient)
    },
    onError: (error) =>
      onAviso({
        tipo: 'error',
        texto: mensajeDeError(error, 'No pudimos cambiar el rol. Probá de nuevo en unos minutos.'),
        plan: esRechazoDelPlan(error),
      }),
  })
  // Los que el plan permite, más el actual aunque ya no lo permita.
  const opciones = roles.filter((rol) => rol.disponible || rol.id === usuario.rol?.id)

  return (
    <select
      aria-label={`Rol de ${usuario.nombre}`}
      className="h-9 rounded-md border border-input bg-background px-2 text-sm disabled:opacity-50"
      value={usuario.rol?.id ?? ''}
      disabled={cambiar.isPending}
      onChange={(evento) => cambiar.mutate(evento.target.value)}
    >
      {!usuario.rol && <option value="">Sin rol</option>}
      {opciones.map((rol) => (
        <option key={rol.id} value={rol.id}>
          {rol.nombre}
        </option>
      ))}
    </select>
  )
}

type DatosUsuario = { nombre: string; apellido: string; email: string }

const datosSchema = z.object({
  nombre: z
    .string()
    .trim()
    .min(1, 'Ingresá el nombre')
    .max(100, 'El nombre no puede superar los 100 caracteres'),
  apellido: z.string().trim().max(100, 'El apellido no puede superar los 100 caracteres'),
  email: z.string().trim().toLowerCase().pipe(z.email('Ingresá un correo válido')),
})

const nuevoSchema = datosSchema.extend({
  password: passwordNueva,
  rolId: z.string().min(1, 'Elegí un rol'),
})

type NuevoForm = DatosUsuario & { password: string; rolId: string }

const refrescar = (queryClient: ReturnType<typeof useQueryClient>) => {
  void queryClient.invalidateQueries({ queryKey: ['usuarios'] })
  void queryClient.invalidateQueries({ queryKey: ['roles'] })
}

function NuevoUsuario({ roles, onCreado }: { roles: Rol[]; onCreado: (aviso: Aviso) => void }) {
  const queryClient = useQueryClient()
  const asignables = roles.filter((rol) => rol.disponible)
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm<NuevoForm>({
    resolver: zodResolver(nuevoSchema),
    defaultValues: { nombre: '', apellido: '', email: '', password: '', rolId: '' },
  })
  const crear = useMutation({
    mutationFn: async ({ apellido, ...datos }: NuevoForm) =>
      (
        await api.post<UsuarioDeEmpresa>('/usuarios', {
          ...datos,
          ...(apellido ? { apellido } : {}),
        })
      ).data,
    onSuccess: (usuario) => {
      reset()
      refrescar(queryClient)
      onCreado({
        tipo: 'ok',
        texto: usuario.esCompartida
          ? `Creamos la cuenta compartida ${usuario.email}. Pasale la contraseña al personal.`
          : `Creamos la cuenta de ${usuario.nombre}.`,
      })
    },
    onError: (error) => {
      if (isAxiosError(error) && error.response?.status === 409) {
        setError('email', { message: 'Ya existe una cuenta con ese correo' }, { shouldFocus: true })
      }
    },
  })

  return (
    <form
      noValidate
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={handleSubmit((datos) => crear.mutate(datos))}
    >
      <div className="grid gap-1">
        <Label htmlFor="nuevo-nombre">Nombre</Label>
        <Input id="nuevo-nombre" aria-invalid={!!errors.nombre} {...register('nombre')} />
        <MensajeCampo error={errors.nombre?.message} />
      </div>
      <div className="grid gap-1">
        <Label htmlFor="nuevo-apellido">Apellido (opcional)</Label>
        <Input id="nuevo-apellido" {...register('apellido')} />
        <MensajeCampo error={errors.apellido?.message} />
      </div>
      <div className="grid gap-1">
        <Label htmlFor="nuevo-email">Correo</Label>
        <Input
          id="nuevo-email"
          type="email"
          autoComplete="off"
          aria-invalid={!!errors.email}
          {...register('email')}
        />
        <MensajeCampo error={errors.email?.message} />
      </div>
      <div className="grid gap-1">
        <Label htmlFor="nuevo-password">Contraseña inicial</Label>
        <Input
          id="nuevo-password"
          type="password"
          autoComplete="new-password"
          aria-invalid={!!errors.password}
          {...register('password')}
        />
        <MensajeCampo error={errors.password?.message} ayuda={AYUDA_PASSWORD} />
      </div>
      <div className="grid gap-1">
        <Label htmlFor="nuevo-rol">Rol</Label>
        <select
          id="nuevo-rol"
          className="h-8 rounded-lg border border-input bg-background px-2 text-sm"
          aria-invalid={!!errors.rolId}
          {...register('rolId')}
        >
          <option value="">Elegí un rol</option>
          {asignables.map((rol) => (
            <option key={rol.id} value={rol.id}>
              {rol.nombre}
            </option>
          ))}
        </select>
        <MensajeCampo error={errors.rolId?.message} />
      </div>
      <div className="flex items-end">
        <Button type="submit" disabled={crear.isPending}>
          {crear.isPending ? 'Creando…' : 'Crear usuario'}
        </Button>
      </div>
      {crear.isError && !(isAxiosError(crear.error) && crear.error.response?.status === 409) && (
        <div className="sm:col-span-2">
          <AvisoError error={crear.error} generico="No pudimos crear el usuario." />
        </div>
      )}
    </form>
  )
}

function EditarUsuario({ usuario, onListo }: { usuario: UsuarioDeEmpresa; onListo: () => void }) {
  const queryClient = useQueryClient()
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isDirty },
  } = useForm<DatosUsuario>({
    resolver: zodResolver(datosSchema),
    defaultValues: {
      nombre: usuario.nombre,
      apellido: usuario.apellido ?? '',
      email: usuario.email,
    },
  })
  const guardar = useMutation({
    mutationFn: (datos: DatosUsuario) => api.patch(`/usuarios/${usuario.id}`, datos),
    onSuccess: () => {
      refrescar(queryClient)
      onListo()
    },
    onError: (error) => {
      if (isAxiosError(error) && error.response?.status === 409) {
        setError('email', { message: 'Ese correo ya está en uso' }, { shouldFocus: true })
      }
    },
  })
  return (
    <form
      noValidate
      className="grid gap-2 sm:grid-cols-4"
      onSubmit={handleSubmit((datos) => guardar.mutate(datos))}
    >
      <div className="grid gap-1">
        <Label htmlFor={`nombre-${usuario.id}`}>Nombre</Label>
        <Input id={`nombre-${usuario.id}`} {...register('nombre')} />
        <MensajeCampo error={errors.nombre?.message} />
      </div>
      <div className="grid gap-1">
        <Label htmlFor={`apellido-${usuario.id}`}>Apellido</Label>
        <Input id={`apellido-${usuario.id}`} {...register('apellido')} />
        <MensajeCampo error={errors.apellido?.message} />
      </div>
      <div className="grid gap-1">
        <Label htmlFor={`email-${usuario.id}`}>Correo</Label>
        <Input id={`email-${usuario.id}`} type="email" {...register('email')} />
        <MensajeCampo error={errors.email?.message} />
      </div>
      <div className="flex items-end gap-2">
        <Button type="submit" size="sm" disabled={!isDirty || guardar.isPending}>
          Guardar
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onListo}>
          Cancelar
        </Button>
      </div>
      {guardar.isError &&
        !(isAxiosError(guardar.error) && guardar.error.response?.status === 409) && (
          <div className="sm:col-span-4">
            <AvisoError error={guardar.error} generico="No pudimos guardar los cambios." />
          </div>
        )}
    </form>
  )
}

function CambiarPassword({
  usuario,
  onListo,
}: {
  usuario: UsuarioDeEmpresa
  onListo: (aviso?: Aviso) => void
}) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<{ password: string }>({
    resolver: zodResolver(z.object({ password: passwordNueva })),
    defaultValues: { password: '' },
  })
  const cambiar = useMutation({
    mutationFn: ({ password }: { password: string }) =>
      api.patch(`/usuarios/${usuario.id}/password`, { password }),
    onSuccess: () =>
      onListo({
        tipo: 'ok',
        texto: `Cambiamos la contraseña de ${usuario.nombre} y cerramos sus sesiones abiertas.`,
      }),
  })
  return (
    <form
      noValidate
      className="flex flex-wrap items-end gap-2"
      onSubmit={handleSubmit((datos) => cambiar.mutate(datos))}
    >
      <div className="grid gap-1">
        <Label htmlFor={`password-${usuario.id}`}>Contraseña nueva</Label>
        <Input
          id={`password-${usuario.id}`}
          type="password"
          autoComplete="new-password"
          {...register('password')}
        />
        <MensajeCampo error={errors.password?.message} ayuda={AYUDA_PASSWORD} />
      </div>
      <Button type="submit" size="sm" disabled={cambiar.isPending}>
        Cambiar
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => onListo()}>
        Cancelar
      </Button>
      {cambiar.isError && (
        <AvisoError error={cambiar.error} generico="No pudimos cambiar la contraseña." />
      )}
    </form>
  )
}

// Encargados y empleados trabajan solo en las sucursales asignadas (HU-01-22).
function AsignarSucursales({
  usuario,
  sucursales,
  onListo,
}: {
  usuario: UsuarioDeEmpresa
  sucursales: SucursalPropia[]
  onListo: (aviso?: Aviso) => void
}) {
  const queryClient = useQueryClient()
  const [elegidas, setElegidas] = useState(() => usuario.sucursales.map((s) => s.id))
  const guardar = useMutation({
    mutationFn: () => api.put(`/usuarios/${usuario.id}/sucursales`, { sucursalIds: elegidas }),
    onSuccess: () => {
      refrescar(queryClient)
      // La pantalla de sucursales muestra cuántos usuarios tiene cada una.
      void queryClient.invalidateQueries({ queryKey: ['sucursales'] })
      onListo({ tipo: 'ok', texto: `Actualizamos las sucursales de ${usuario.nombre}.` })
    },
  })
  const alternar = (id: string) =>
    setElegidas((actuales) =>
      actuales.includes(id) ? actuales.filter((otra) => otra !== id) : [...actuales, id],
    )

  return (
    <form
      className="grid gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        guardar.mutate()
      }}
    >
      <fieldset className="flex flex-wrap gap-x-4 gap-y-1">
        <legend className="mb-1 text-sm font-medium">Sucursales de {usuario.nombre}</legend>
        {sucursales.map((sucursal) => (
          <label key={sucursal.id} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={elegidas.includes(sucursal.id)}
              onChange={() => alternar(sucursal.id)}
            />
            {sucursal.nombre}
          </label>
        ))}
      </fieldset>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={guardar.isPending || elegidas.length === 0}>
          Guardar
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => onListo()}>
          Cancelar
        </Button>
        {elegidas.length === 0 && (
          <span className="text-sm text-muted-foreground">Elegí al menos una sucursal.</span>
        )}
      </div>
      {guardar.isError && (
        <AvisoError error={guardar.error} generico="No pudimos guardar las sucursales." />
      )}
    </form>
  )
}

function BotonEstado({
  usuario,
  onAviso,
}: {
  usuario: UsuarioDeEmpresa
  onAviso: (aviso: Aviso) => void
}) {
  const queryClient = useQueryClient()
  const cambiar = useMutation({
    mutationFn: () => api.patch(`/usuarios/${usuario.id}/estado`, { activo: !usuario.activo }),
    onSuccess: () => {
      refrescar(queryClient)
      onAviso({
        tipo: 'ok',
        texto: usuario.activo
          ? `Desactivamos a ${usuario.nombre}: ya no puede ingresar.`
          : `Reactivamos a ${usuario.nombre}.`,
      })
    },
    onError: (error) =>
      onAviso({
        tipo: 'error',
        texto: mensajeDeError(error, 'No pudimos cambiar el estado.'),
        plan: esRechazoDelPlan(error),
      }),
  })
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={cambiar.isPending}
      onClick={() => cambiar.mutate()}
    >
      {usuario.activo ? 'Desactivar' : 'Reactivar'}
    </Button>
  )
}

function TablaUsuarios({ yo, roles }: { yo?: string; roles: Rol[] }) {
  const { puede, data: mios } = usePermisos()
  const usuarios = useUsuarios()
  const empresa = useEmpresaActual()
  const [aviso, setAviso] = useState<Aviso | null>(null)
  const [abierto, setAbierto] = useState<{
    id: string
    que: 'editar' | 'password' | 'sucursales'
  } | null>(null)
  const gestiona = puede('usuarios.gestionar')
  // Los roles, y los usuarios que los tienen, sin más permisos que los propios.
  const gestionables = roles.filter(noSuperaA(mios?.permisos ?? []))
  // Con una sola sucursal no hay nada que asignar, salvo a quien quedó sin
  // ninguna porque se desactivó la suya (HU-01-21).
  const sucursales = useMisSucursales(gestiona)
  const variasSucursales = (sucursales.data?.length ?? 0) > 1
  const esAdministrador = (usuario: UsuarioDeEmpresa) =>
    roles.find((rol) => rol.id === usuario.rol?.id)?.esAdministrador ?? false
  // En Básico no hay ningún rol para asignar: no se pueden sumar usuarios.
  const puedeSumar = roles.some((rol) => rol.disponible)
  const plan = empresa.data?.suscripcion?.plan.nombre

  return (
    <Card>
      <CardHeader>
        <CardTitle>Usuarios</CardTitle>
        <CardDescription>
          {gestiona
            ? 'Creá cuentas, cambiá sus datos y su rol, o desactivalas. Los cambios rigen en el próximo pedido de cada usuario.'
            : 'Las personas de tu empresa y su rol.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {aviso && (
          <p
            role={aviso.tipo === 'ok' ? 'status' : 'alert'}
            className={aviso.tipo === 'ok' ? 'text-muted-foreground' : 'text-destructive'}
          >
            {aviso.texto}
            {aviso.plan && (
              <>
                {' '}
                <Link to="/planes" className="underline">
                  Ver planes
                </Link>
              </>
            )}
          </p>
        )}
        {gestiona &&
          (puedeSumar ? (
            <NuevoUsuario roles={gestionables} onCreado={setAviso} />
          ) : (
            <p className="text-muted-foreground">
              Tu plan{plan ? ` ${plan}` : ''} es para una sola persona: no permite sumar usuarios.{' '}
              <Link to="/planes" className="underline">
                Ver planes
              </Link>
            </p>
          ))}
        {usuarios.isPending && <p>Cargando…</p>}
        {usuarios.isError && <p role="alert">No pudimos cargar los usuarios.</p>}
        {usuarios.data && (
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th className="py-2 font-normal">Nombre</th>
                <th className="py-2 font-normal">Correo</th>
                <th className="py-2 font-normal">Rol</th>
                <th className="py-2 font-normal">Sucursales</th>
                <th className="py-2 font-normal">Estado</th>
                {gestiona && <th className="py-2 font-normal">Acciones</th>}
              </tr>
            </thead>
            <tbody>
              {usuarios.data.map((usuario) => {
                // La propia cuenta se maneja en Mi perfil; la del Dueño, solo él.
                const editable =
                  gestiona &&
                  usuario.id !== yo &&
                  usuario.rol?.clave !== 'DUENO' &&
                  (!usuario.rol || gestionables.some((rol) => rol.id === usuario.rol?.id))
                const abiertoAca = abierto?.id === usuario.id ? abierto.que : null
                return (
                  <Fragment key={usuario.id}>
                    <tr className="border-t">
                      <td className="py-2">
                        {[usuario.nombre, usuario.apellido].filter(Boolean).join(' ')}
                        {usuario.id === yo && <span className="text-muted-foreground"> (vos)</span>}
                        {usuario.esCompartida && (
                          <span className="block text-xs text-muted-foreground">
                            Cuenta compartida del personal
                          </span>
                        )}
                      </td>
                      <td className="py-2">{usuario.email}</td>
                      <td className="py-2">
                        {editable ? (
                          <SelectorRol usuario={usuario} roles={gestionables} onAviso={setAviso} />
                        ) : (
                          (usuario.rol?.nombre ?? 'Sin rol')
                        )}
                      </td>
                      <td className="py-2">
                        {esAdministrador(usuario)
                          ? 'Todas'
                          : usuario.sucursales.map((s) => s.nombre).join(', ') || 'Ninguna'}
                      </td>
                      <td className="py-2">{usuario.activo ? 'Activo' : 'Inactivo'}</td>
                      {gestiona && (
                        <td className="py-2">
                          {editable && (
                            <div className="flex flex-wrap gap-1">
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setAbierto({ id: usuario.id, que: 'editar' })}
                              >
                                Editar
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setAbierto({ id: usuario.id, que: 'password' })}
                              >
                                Contraseña
                              </Button>
                              {(variasSucursales || usuario.sucursales.length === 0) &&
                                usuario.activo &&
                                !esAdministrador(usuario) && (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() =>
                                      setAbierto({ id: usuario.id, que: 'sucursales' })
                                    }
                                  >
                                    Sucursales
                                  </Button>
                                )}
                              <BotonEstado usuario={usuario} onAviso={setAviso} />
                            </div>
                          )}
                        </td>
                      )}
                    </tr>
                    {abiertoAca && (
                      <tr>
                        <td colSpan={6} className="pb-3">
                          {abiertoAca === 'editar' ? (
                            <EditarUsuario usuario={usuario} onListo={() => setAbierto(null)} />
                          ) : abiertoAca === 'sucursales' ? (
                            <AsignarSucursales
                              usuario={usuario}
                              sucursales={sucursales.data ?? []}
                              onListo={(nuevo) => {
                                setAbierto(null)
                                if (nuevo) setAviso(nuevo)
                              }}
                            />
                          ) : (
                            <CambiarPassword
                              usuario={usuario}
                              onListo={(nuevo) => {
                                setAbierto(null)
                                if (nuevo) setAviso(nuevo)
                              }}
                            />
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        )}
      </CardContent>
    </Card>
  )
}

function MatrizPermisos({ roles }: { roles: Rol[] }) {
  const { puede } = usePermisos()
  const catalogo = useCatalogoPermisos()
  const modulos = [...new Set(catalogo.data?.map((p) => p.modulo))]

  return (
    <Card>
      <CardHeader>
        <CardTitle>Roles y permisos</CardTitle>
        <CardDescription>
          Qué puede hacer cada rol. Los roles que tu plan no incluye aparecen en gris.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {puede('roles.gestionar') && <GestionRoles roles={roles} />}
        {catalogo.isPending && <p>Cargando…</p>}
        {catalogo.data && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className="py-2 text-left font-normal text-muted-foreground">Permiso</th>
                  {roles.map((rol) => (
                    <th
                      key={rol.id}
                      scope="col"
                      className={`px-2 py-2 text-center font-medium ${
                        rol.disponible || rol.clave === 'DUENO' ? '' : 'text-muted-foreground'
                      }`}
                    >
                      {rol.nombre}
                      <span className="block text-xs font-normal text-muted-foreground">
                        {rol.usuarios} {rol.usuarios === 1 ? 'usuario' : 'usuarios'}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {modulos.map((modulo) => (
                  <Fragment key={modulo}>
                    <tr>
                      <th
                        colSpan={roles.length + 1}
                        scope="colgroup"
                        className="pt-4 pb-1 text-left font-medium"
                      >
                        {modulo}
                      </th>
                    </tr>
                    {catalogo.data
                      .filter((permiso) => permiso.modulo === modulo)
                      .map((permiso) => (
                        <tr key={permiso.codigo} className="border-t">
                          <th scope="row" className="py-1.5 text-left font-normal">
                            {permiso.descripcion}
                          </th>
                          {roles.map((rol) => {
                            const tiene = rol.permisos.includes(permiso.codigo)
                            return (
                              <td key={rol.id} className="px-2 text-center">
                                <span aria-label={tiene ? 'Sí' : 'No'}>{tiene ? '✓' : '·'}</span>
                              </td>
                            )
                          })}
                        </tr>
                      ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

export function UsuariosPage() {
  const { puede } = usePermisos()
  const yo = useQuery({
    queryKey: ['usuario'],
    queryFn: async () => (await api.get<Usuario>('/auth/me')).data,
  })
  const roles = useRoles()

  return (
    <div className="mx-auto grid max-w-5xl gap-6 p-6">
      <h1 className="text-xl font-medium">Usuarios y roles</h1>
      {roles.isPending && <p>Cargando…</p>}
      {roles.isError && (
        <p role="alert">{mensajeDeError(roles.error, 'No pudimos cargar los roles.')}</p>
      )}
      {roles.data && (
        <>
          <TablaUsuarios yo={yo.data?.id} roles={roles.data} />
          {puede('usuarios.gestionar') && (
            <>
              <InvitarUsuario roles={roles.data} />
              <InvitacionesEnviadas />
            </>
          )}
          <MatrizPermisos roles={roles.data} />
        </>
      )}
    </div>
  )
}
