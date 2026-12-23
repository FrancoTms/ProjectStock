import { useQuery, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import type { ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ReenviarVerificacion } from '@/components/AvisoVerificacion'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { api } from '@/lib/api'
import { useToken } from '@/lib/sesion'
import { useUsuarioActual } from '@/lib/usuario'

// Destino del enlace que llega por correo (HU-01-14). Se verifica al abrirla.
export function VerificarCorreoPage() {
  const enlace = useLocation().hash.slice(1)
  const haySesion = !!useToken()
  const queryClient = useQueryClient()
  const verificacion = useQuery({
    queryKey: ['verificacion', enlace],
    queryFn: async () => {
      await api.post('/auth/verificacion', { token: enlace })
      // Actualiza el aviso si la cuenta está abierta en este navegador.
      void queryClient.invalidateQueries({ queryKey: ['usuario'] })
      return true
    },
    enabled: !!enlace,
    // Un enlace vencido no se arregla reintentando.
    retry: false,
    staleTime: Infinity,
  })

  if (verificacion.data) {
    return (
      <Marco titulo="Correo verificado">
        <p role="status">Confirmamos que el correo es tuyo. Ya podés usar tu cuenta.</p>
        <Button asChild size="lg">
          <Link to={haySesion ? '/panel' : '/login'}>
            {haySesion ? 'Ir al panel' : 'Iniciar sesión'}
          </Link>
        </Button>
      </Marco>
    )
  }

  if (!enlace || (isAxiosError(verificacion.error) && verificacion.error.response?.status === 410)) {
    return (
      <Marco titulo="No pudimos verificar tu correo">
        <p role="alert" className="text-destructive">
          El enlace no es válido o venció.
        </p>
        {haySesion ? <PedirOtro /> : <IniciarSesionParaPedirOtro />}
      </Marco>
    )
  }

  if (verificacion.isError) {
    return (
      <Marco titulo="No pudimos verificar tu correo">
        <p role="alert" className="text-destructive">
          Hubo un problema de conexión. Probá de nuevo en unos minutos.
        </p>
        <Button size="lg" onClick={() => void verificacion.refetch()}>
          Reintentar
        </Button>
      </Marco>
    )
  }

  return (
    <Marco titulo="Verificando tu correo">
      <p>Un momento…</p>
    </Marco>
  )
}

function Marco({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <main className="flex min-h-svh items-center justify-center bg-slate-100 p-6">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>{titulo}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">{children}</CardContent>
      </Card>
    </main>
  )
}

function PedirOtro() {
  const usuario = useUsuarioActual()
  if (usuario.isPending) return <p>Cargando…</p>
  if (usuario.isError) return <p>No pudimos cargar tu cuenta. Recargá la página.</p>
  const { email, emailVerificado } = usuario.data
  return (
    <>
      {emailVerificado ? (
        <p className="wrap-anywhere">Tu correo {email} ya está verificado.</p>
      ) : (
        <ReenviarVerificacion key={email} email={email} />
      )}
      <Button asChild size="lg" variant="outline">
        <Link to="/panel">Ir al panel</Link>
      </Button>
    </>
  )
}

function IniciarSesionParaPedirOtro() {
  return (
    <>
      <p>Iniciá sesión y pedí otro desde el aviso del panel.</p>
      <Button asChild size="lg">
        <Link to="/login">Iniciar sesión</Link>
      </Button>
    </>
  )
}
