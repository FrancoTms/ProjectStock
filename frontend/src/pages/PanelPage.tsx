import { useMutation, useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { ConPermiso } from '@/components/ConPermiso'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { useEmpresaActual } from '@/lib/empresa'
import { usePermisos } from '@/lib/permisos'
import { borrarSesion, type Usuario } from '@/lib/sesion'

export function PanelPage() {
  const usuario = useQuery({
    queryKey: ['usuario'],
    queryFn: async () => (await api.get<Usuario>('/auth/me')).data,
  })

  const sinEmpresa = usuario.data && !usuario.data.negocioId
  const empresa = useEmpresaActual(!!usuario.data?.negocioId)
  const suscripcion = empresa.data?.suscripcion
  const { data: misPermisos } = usePermisos()

  const logout = useMutation({
    mutationFn: () => api.post('/auth/logout'),
    // Aunque falle la conexión, en este navegador la sesión se cierra igual.
    onSettled: () => borrarSesion(),
  })

  return (
    <div className="min-h-svh bg-slate-100">
      <header className="flex items-center justify-between gap-4 border-b bg-background px-6 py-3">
        <span className="font-medium">StockAI</span>
        <div className="flex gap-2">
          <ConPermiso permisos={['usuarios.ver']}>
            <Button variant="ghost" asChild>
              <Link to="/usuarios">Usuarios y roles</Link>
            </Button>
          </ConPermiso>
          <Button variant="ghost" asChild>
            <Link to="/perfil">Mi perfil</Link>
          </Button>
          <Button variant="outline" disabled={logout.isPending} onClick={() => logout.mutate()}>
            Cerrar sesión
          </Button>
        </div>
      </header>
      <main className="p-6">
        {usuario.isPending && <p>Cargando…</p>}
        {usuario.isError && <p role="alert">No pudimos cargar tus datos. Probá recargar la página.</p>}
        {usuario.data && (
          <>
            <h1 className="text-xl font-medium">Hola, {usuario.data.nombre}</h1>
            {sinEmpresa && (
              <div className="mt-3 grid justify-items-start gap-3">
                <p className="text-muted-foreground">Todavía no tenés una empresa asociada.</p>
                <Button asChild>
                  <Link to="/empresa/nueva">Crear mi empresa</Link>
                </Button>
              </div>
            )}
            {empresa.data && (
              <p className="mt-1 text-muted-foreground">
                {empresa.data.nombre}
                {misPermisos?.rol && <> · {misPermisos.rol.nombre}</>}
                {suscripcion && <> · Plan {suscripcion.plan.nombre}</>}
              </p>
            )}
            {suscripcion?.planSolicitado && (
              <p role="status" className="mt-3 rounded-lg bg-amber-50 p-3 text-amber-900">
                Solicitaste el plan {suscripcion.planSolicitado.nombre}. Mientras StockAI lo
                activa, tu empresa funciona con el plan {suscripcion.plan.nombre}.
              </p>
            )}
          </>
        )}
      </main>
    </div>
  )
}
