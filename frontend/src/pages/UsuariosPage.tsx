import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Fragment, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { api } from '@/lib/api'
import {
  mensajeDeError,
  type Rol,
  type UsuarioDeEmpresa,
  useCatalogoPermisos,
  usePermisos,
  useRoles,
  useUsuarios,
} from '@/lib/permisos'
import type { Usuario } from '@/lib/sesion'

type Aviso = { tipo: 'ok' | 'error'; texto: string }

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
      void queryClient.invalidateQueries({ queryKey: ['usuarios'] })
      void queryClient.invalidateQueries({ queryKey: ['roles'] })
    },
    onError: (error) =>
      onAviso({
        tipo: 'error',
        texto: mensajeDeError(error, 'No pudimos cambiar el rol. Probá de nuevo en unos minutos.'),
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

function TablaUsuarios({ yo, roles }: { yo?: string; roles: Rol[] }) {
  const { puede } = usePermisos()
  const usuarios = useUsuarios()
  const [aviso, setAviso] = useState<Aviso | null>(null)
  const gestiona = puede('usuarios.gestionar')

  return (
    <Card>
      <CardHeader>
        <CardTitle>Usuarios</CardTitle>
        <CardDescription>
          {gestiona
            ? 'Elegí el rol de cada usuario. El cambio rige en su próximo pedido.'
            : 'Las personas de tu empresa y su rol.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        {aviso && (
          <p
            role={aviso.tipo === 'ok' ? 'status' : 'alert'}
            className={aviso.tipo === 'ok' ? 'text-muted-foreground' : 'text-destructive'}
          >
            {aviso.texto}
          </p>
        )}
        {usuarios.isPending && <p>Cargando…</p>}
        {usuarios.isError && <p role="alert">No pudimos cargar los usuarios.</p>}
        {usuarios.data && (
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th className="py-2 font-normal">Nombre</th>
                <th className="py-2 font-normal">Correo</th>
                <th className="py-2 font-normal">Rol</th>
              </tr>
            </thead>
            <tbody>
              {usuarios.data.map((usuario) => {
                // El propio rol y el del Dueño no se cambian.
                const editable = gestiona && usuario.id !== yo && usuario.rol?.clave !== 'DUENO'
                return (
                  <tr key={usuario.id} className="border-t">
                    <td className="py-2">
                      {usuario.nombre}
                      {usuario.id === yo && <span className="text-muted-foreground"> (vos)</span>}
                      {!usuario.activo && (
                        <span className="text-muted-foreground"> · desactivado</span>
                      )}
                    </td>
                    <td className="py-2">{usuario.email}</td>
                    <td className="py-2">
                      {editable ? (
                        <SelectorRol usuario={usuario} roles={roles} onAviso={setAviso} />
                      ) : (
                        (usuario.rol?.nombre ?? 'Sin rol')
                      )}
                    </td>
                  </tr>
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
      <CardContent className="overflow-x-auto">
        {catalogo.isPending && <p>Cargando…</p>}
        {catalogo.data && (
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
        )}
      </CardContent>
    </Card>
  )
}

export function UsuariosPage() {
  const yo = useQuery({
    queryKey: ['usuario'],
    queryFn: async () => (await api.get<Usuario>('/auth/me')).data,
  })
  const roles = useRoles()

  return (
    <div className="min-h-svh bg-muted/40">
      <header className="flex items-center justify-between gap-4 border-b bg-background px-6 py-3">
        <span className="font-medium">StockAI</span>
        <Button variant="ghost" asChild>
          <Link to="/panel">Volver al panel</Link>
        </Button>
      </header>
      <main className="mx-auto grid max-w-5xl gap-6 p-6">
        <h1 className="text-xl font-medium">Usuarios y roles</h1>
        {roles.isPending && <p>Cargando…</p>}
        {roles.isError && (
          <p role="alert">{mensajeDeError(roles.error, 'No pudimos cargar los roles.')}</p>
        )}
        {roles.data && (
          <>
            <TablaUsuarios yo={yo.data?.id} roles={roles.data} />
            <MatrizPermisos roles={roles.data} />
          </>
        )}
      </main>
    </div>
  )
}
