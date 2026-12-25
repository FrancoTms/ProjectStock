import { useEffect } from 'react'
import { useBlocker } from 'react-router-dom'
import { Button } from '@/components/ui/button'

// Antes de perder lo escrito, avisa si se va a otra pantalla. Al cerrar o recargar la
// pestaña, pregunta el navegador.
export function SinGuardar({ que }: { que: string }) {
  const salida = useBlocker(
    ({ currentLocation, nextLocation }) => currentLocation.pathname !== nextLocation.pathname,
  )
  useEffect(() => {
    const avisar = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', avisar)
    return () => window.removeEventListener('beforeunload', avisar)
  }, [])
  if (salida.state !== 'blocked') return null
  return (
    <div
      role="alert"
      className="sticky top-2 z-10 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900"
    >
      <p className="font-medium">Tenés {que} sin guardar.</p>
      <Button size="sm" onClick={() => salida.reset()}>
        Seguir cargando
      </Button>
      <Button size="sm" variant="ghost" onClick={() => salida.proceed()}>
        Salir sin guardar
      </Button>
    </div>
  )
}
