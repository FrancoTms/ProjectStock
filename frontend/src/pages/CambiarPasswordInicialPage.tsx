import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Navigate, useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { borrarSesion, type Usuario } from '@/lib/sesion'
import { useUsuarioActual } from '@/lib/usuario'
import { CambioPassword } from '@/pages/PerfilPage'

// Primer ingreso de un usuario creado por el administrador (HU-01-13).
export function CambiarPasswordInicialPage() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const usuario = useUsuarioActual()
  const logout = useMutation({
    mutationFn: () => api.post('/auth/logout'),
    onSettled: () => borrarSesion(),
  })

  if (usuario.data && !usuario.data.passwordInicial) return <Navigate to="/panel" replace />

  const listo = () => {
    queryClient.setQueryData<Usuario>(['usuario'], (actual) =>
      actual ? { ...actual, passwordInicial: false } : actual,
    )
    void navigate('/panel', { replace: true })
  }

  return (
    <div className="min-h-svh bg-muted/40">
      <header className="flex items-center justify-between gap-4 border-b bg-background px-6 py-3">
        <span className="font-medium">StockAI</span>
        <Button variant="outline" disabled={logout.isPending} onClick={() => logout.mutate()}>
          Cerrar sesión
        </Button>
      </header>
      <main className="mx-auto grid max-w-lg gap-4 p-6">
        <h1 className="text-xl font-medium">
          {usuario.data ? `Hola, ${usuario.data.nombre}` : 'Hola'}
        </h1>
        <p className="text-muted-foreground">
          Tu cuenta la creó un administrador de la empresa. Antes de seguir, definí tu propia
          contraseña para que nadie más la conozca.
        </p>
        <CambioPassword
          titulo="Definí tu contraseña"
          descripcion="En contraseña actual poné la que te dio el administrador."
          onCambiada={listo}
        />
      </main>
    </div>
  )
}
