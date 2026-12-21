import { Link, useLocation } from 'react-router-dom'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

// Destino del registro. El formulario de ingreso se agrega con HU-01-02.
export function LoginPage() {
  const { state } = useLocation()

  return (
    <main className="flex min-h-svh items-center justify-center bg-slate-100 p-6">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>Iniciar sesión</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          {state?.registrado && (
            <p role="status" className="rounded-lg bg-green-50 p-3 text-green-800">
              Tu cuenta se creó correctamente.
            </p>
          )}
          <p className="text-muted-foreground">El inicio de sesión todavía no está disponible.</p>
          <Link to="/registro" className="underline underline-offset-4">
            Crear una cuenta
          </Link>
        </CardContent>
      </Card>
    </main>
  )
}
