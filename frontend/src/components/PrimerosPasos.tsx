import { Circle, CircleCheck, Clock, Lock } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { type EstadoPaso, usePrimerosPasos } from '@/lib/primeros-pasos'

const ICONOS = {
  PENDIENTE: Circle,
  COMPLETADO: CircleCheck,
  NO_INCLUIDO: Lock,
  PROXIMAMENTE: Clock,
} satisfies Record<EstadoPaso, unknown>

type Pasos = ReturnType<typeof usePrimerosPasos>['pasos']

export function ListaPasos({ pasos, onNavegar }: { pasos: Pasos; onNavegar?: () => void }) {
  return (
    <ul className="grid gap-3 text-sm">
      {pasos.map(({ clave, titulo, descripcion, ruta, estado }) => {
        const Icono = ICONOS[estado]
        const hecho = estado === 'COMPLETADO'
        return (
          <li key={clave} className="flex gap-3">
            <Icono
              aria-hidden
              className={`mt-0.5 size-4 shrink-0 ${hecho ? 'text-green-700' : 'text-muted-foreground'}`}
            />
            <div className="grid gap-0.5">
              {estado === 'PENDIENTE' ? (
                <Link to={ruta} onClick={onNavegar} className="font-medium underline">
                  {titulo}
                </Link>
              ) : (
                <span className="text-muted-foreground">
                  {titulo}
                  {hecho && <span className="sr-only"> (completado)</span>}
                </span>
              )}
              {estado === 'PENDIENTE' && (
                <span className="text-muted-foreground">{descripcion}</span>
              )}
              {estado === 'PROXIMAMENTE' && (
                <span className="text-muted-foreground">Próximamente.</span>
              )}
              {estado === 'NO_INCLUIDO' && (
                <span className="text-muted-foreground">
                  Tu plan no lo incluye.{' '}
                  <Link to="/planes" onClick={onNavegar} className="underline">
                    Ver planes
                  </Link>
                </span>
              )}
            </div>
          </li>
        )
      })}
    </ul>
  )
}

// En el panel, hasta completarlos u ocultarlos (HU-01-34). Ocultos, los pendientes
// siguen en la ayuda. La preferencia queda en este navegador.
export function PrimerosPasosPanel({ negocioId }: { negocioId: string }) {
  const clave = `stockai.pasos-ocultos.${negocioId}`
  const [oculto, setOculto] = useState(() => localStorage.getItem(clave) === '1')
  const { pasos, hechos, total, terminado } = usePrimerosPasos()
  if (oculto || terminado) return null

  const ocultar = () => {
    localStorage.setItem(clave, '1')
    setOculto(true)
  }
  return (
    <Card className="mt-6 max-w-xl">
      <CardHeader>
        <CardTitle>Primeros pasos</CardTitle>
        <CardDescription>
          {hechos} de {total} completados. Se marcan solos a medida que avanzás.
        </CardDescription>
        <CardAction>
          <Button
            variant="ghost"
            size="sm"
            title="Los seguís viendo en la ayuda"
            onClick={ocultar}
          >
            Ocultar
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        <ListaPasos pasos={pasos} />
      </CardContent>
    </Card>
  )
}
