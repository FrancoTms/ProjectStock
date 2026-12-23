import { useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { CONTACTO_STOCKAI } from '@/lib/soporte'
import { useCerrarSesion } from '@/lib/usuario'

// Lo que ve el personal de una empresa suspendida o dada de baja (HU-01-36).
// Los datos siguen guardados: al reactivarla, todo vuelve a estar disponible.
export function EmpresaSuspendidaPage({ baja = false }: { baja?: boolean }) {
  const queryClient = useQueryClient()
  const logout = useCerrarSesion()

  return (
    <main className="flex min-h-svh items-center justify-center bg-muted/40 p-6">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>
            {baja ? 'Tu empresa está dada de baja' : 'Tu empresa está suspendida'}
          </CardTitle>
          <CardDescription>
            Por ahora no se puede usar StockAI. Tus datos siguen guardados.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <p>
            Para {baja ? 'volver a usar el servicio' : 'reactivarla'}, comunicate con StockAI en{' '}
            <a className="font-medium underline" href={`mailto:${CONTACTO_STOCKAI}`}>
              {CONTACTO_STOCKAI}
            </a>
            .
          </p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void queryClient.invalidateQueries({ queryKey: ['usuario'] })}>
              Volver a intentar
            </Button>
            <Button variant="outline" disabled={logout.isPending} onClick={() => logout.mutate()}>
              Cerrar sesión
            </Button>
          </div>
        </CardContent>
      </Card>
    </main>
  )
}
