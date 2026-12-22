import { useMutation, useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { usePlanElegido } from '@/lib/planes'
import { borrarSesion, type Usuario } from '@/lib/sesion'

export function PanelPage() {
  const usuario = useQuery({
    queryKey: ['usuario'],
    queryFn: async () => (await api.get<Usuario>('/auth/me')).data,
  })

  const sinEmpresa = usuario.data && !usuario.data.negocioId
  const elegido = usePlanElegido(!!sinEmpresa)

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
              <p className="mt-1 text-muted-foreground">Todavía no tenés una empresa asociada.</p>
            )}
            {sinEmpresa && elegido.data && (
              <p className="mt-3">
                {elegido.data.plan ? (
                  <>
                    Elegiste el plan <strong>{elegido.data.plan.nombre}</strong>.{' '}
                    <Link to="/planes" className="underline underline-offset-4">
                      Cambiar
                    </Link>
                  </>
                ) : (
                  <Button asChild>
                    <Link to="/planes">Elegí el plan para tu empresa</Link>
                  </Button>
                )}
              </p>
            )}
          </>
        )}
      </main>
    </div>
  )
}
