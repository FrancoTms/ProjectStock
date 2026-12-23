import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Navigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import {
  apiPlataforma,
  borrarSesionPlataforma,
  useAdminPlataforma,
  useTokenPlataforma,
} from '@/lib/plataforma'

// Panel interno del equipo de StockAI. La gestión de empresas llega con la
// HU-01-36.
export function PlataformaPage() {
  const token = useTokenPlataforma()
  return token ? <Panel /> : <Navigate to="/plataforma/login" replace />
}

function Panel() {
  const queryClient = useQueryClient()
  const admin = useAdminPlataforma()
  const logout = useMutation({
    mutationFn: () => apiPlataforma.post('/auth/logout'),
    onSettled: () => {
      queryClient.removeQueries({ queryKey: ['plataforma'] })
      borrarSesionPlataforma()
    },
  })

  return (
    <div className="min-h-svh bg-muted/40">
      <header className="flex h-14 items-center justify-between gap-4 bg-slate-900 px-6 text-white">
        <span className="font-semibold tracking-tight">
          StockAI <span className="font-normal text-slate-400">· Panel interno</span>
        </span>
        <div className="flex items-center gap-3 text-sm">
          <span className="hidden sm:inline">{admin.data?.nombre}</span>
          <Button
            variant="secondary"
            size="sm"
            disabled={logout.isPending}
            onClick={() => logout.mutate()}
          >
            Cerrar sesión
          </Button>
        </div>
      </header>
      <main className="mx-auto grid max-w-5xl gap-2 p-6">
        {admin.isPending && <p>Cargando…</p>}
        {admin.data && (
          <>
            <h1 className="text-xl font-medium">Hola, {admin.data.nombre}</h1>
            <p className="text-muted-foreground">
              Desde acá vas a administrar las empresas clientes y sus planes.
            </p>
          </>
        )}
      </main>
    </div>
  )
}
