import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import {
  apiPlataforma,
  borrarSesionPlataforma,
  useAdminPlataforma,
  useTokenPlataforma,
} from '@/lib/plataforma'

const SECCIONES = [
  { ruta: '/plataforma', nombre: 'Empresas' },
  { ruta: '/plataforma/planes', nombre: 'Planes' },
]

// Marco del panel interno del equipo de StockAI (HU-01-35). Cada pantalla del
// panel va adentro.
export function PlataformaPage() {
  const token = useTokenPlataforma()
  return token ? <Panel /> : <Navigate to="/plataforma/login" replace />
}

function Panel() {
  const queryClient = useQueryClient()
  const admin = useAdminPlataforma()
  const enPlanes = useLocation().pathname.startsWith('/plataforma/planes')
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
        <div className="flex items-center gap-6">
          <Link to="/plataforma" className="font-semibold tracking-tight">
            StockAI{' '}
            <span className="hidden font-normal text-slate-400 sm:inline">· Panel interno</span>
          </Link>
          <nav aria-label="Panel interno" className="flex gap-4 text-sm">
            {SECCIONES.map(({ ruta, nombre }) => {
              // El detalle de una empresa también es de "Empresas".
              const actual = enPlanes === (ruta === '/plataforma/planes')
              return (
                <Link
                  key={ruta}
                  to={ruta}
                  aria-current={actual ? 'page' : undefined}
                  className={actual ? 'font-medium' : 'text-slate-400 hover:text-white'}
                >
                  {nombre}
                </Link>
              )
            })}
          </nav>
        </div>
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
      <main className="mx-auto grid max-w-6xl gap-6 p-6">
        <Outlet />
      </main>
    </div>
  )
}
