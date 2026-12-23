import { Link } from 'react-router-dom'
import { esRechazoDelPlan, mensajeDeError } from '@/lib/permisos'

export function MensajeCampo({ error, ayuda }: { error?: string; ayuda?: string }) {
  if (error) return <p className="text-sm text-destructive">{error}</p>
  return ayuda ? <p className="text-sm text-muted-foreground">{ayuda}</p> : null
}

// Si el rechazo es del plan, además del mensaje se ofrece mejorarlo.
export function AvisoError({ error, generico }: { error: unknown; generico: string }) {
  return (
    <p role="alert" className="text-destructive">
      {mensajeDeError(error, generico)}
      {esRechazoDelPlan(error) && (
        <>
          {' '}
          <Link to="/planes" className="underline">
            Ver planes
          </Link>
        </>
      )}
    </p>
  )
}
