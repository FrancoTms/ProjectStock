import { ChevronDown, CircleQuestionMark, Mail, MessageCircle } from 'lucide-react'
import { Popover } from 'radix-ui'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ListaPasos } from '@/components/PrimerosPasos'
import { Button } from '@/components/ui/button'
import { PREGUNTAS } from '@/lib/ayuda'
import { usePermisos } from '@/lib/permisos'
import { usePrimerosPasos } from '@/lib/primeros-pasos'
import { CONTACTOS_SOPORTE } from '@/lib/soporte'
import { useUsuarioActual } from '@/lib/usuario'

const TITULO = 'text-xs font-medium text-muted-foreground'

function Contenido({ onNavegar }: { onNavegar: () => void }) {
  const { data: usuario } = useUsuarioActual()
  const { puede } = usePermisos()
  const { pasos, hechos, total, terminado } = usePrimerosPasos()
  const preguntas = PREGUNTAS.filter(
    ({ permisos = [], conEmpresa, cuentaPropia }) =>
      puede(...permisos) &&
      (!conEmpresa || usuario?.negocioId) &&
      (!cuentaPropia || !usuario?.esCompartida),
  )

  return (
    <div className="divide-y overflow-y-auto">
      {!terminado && (
        <section className="grid gap-3 p-4">
          <h3 className={TITULO}>
            Primeros pasos · {hechos} de {total}
          </h3>
          <ListaPasos pasos={pasos} onNavegar={onNavegar} />
        </section>
      )}
      <section className="grid gap-1 p-4">
        <h3 className={TITULO}>Preguntas frecuentes</h3>
        {preguntas.map(({ pregunta, respuesta, enlace }) => (
          <details key={pregunta} className="group text-sm">
            <summary className="flex cursor-pointer list-none items-start justify-between gap-2 rounded-md py-1.5 font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
              {pregunta}
              <ChevronDown
                aria-hidden
                className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
              />
            </summary>
            <p className="pb-2 text-muted-foreground">
              {respuesta}
              {enlace && (
                <>
                  {' '}
                  <Link to={enlace.ruta} onClick={onNavegar} className="text-foreground underline">
                    {enlace.texto}
                  </Link>
                </>
              )}
            </p>
          </details>
        ))}
      </section>
      <section className="grid gap-2 p-4 text-sm">
        <h3 className={TITULO}>¿No encontraste lo que buscabas?</h3>
        <p>Escribile a soporte de StockAI:</p>
        <ul className="grid gap-1">
          {CONTACTOS_SOPORTE.map(({ tipo, texto, enlace }) => {
            const Icono = tipo === 'correo' ? Mail : MessageCircle
            return (
              <li key={tipo}>
                <a
                  href={enlace}
                  className="inline-flex items-center gap-2 font-medium underline"
                  {...(tipo === 'whatsapp' && { target: '_blank', rel: 'noreferrer' })}
                >
                  <Icono className="size-4 shrink-0" aria-hidden />
                  <span className="sr-only">{tipo === 'correo' ? 'Correo: ' : 'WhatsApp: '}</span>
                  <span className="wrap-anywhere">{texto}</span>
                </a>
              </li>
            )
          })}
        </ul>
      </section>
    </div>
  )
}

// Ayuda de la barra superior: primeros pasos, preguntas frecuentes y contacto de
// soporte (HU-01-34).
export function Ayuda() {
  const [abierta, setAbierta] = useState(false)

  return (
    <Popover.Root open={abierta} onOpenChange={setAbierta}>
      <Popover.Trigger asChild>
        <Button variant="ghost" size="icon" className="shrink-0" aria-label="Ayuda">
          <CircleQuestionMark />
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={6}
          collisionPadding={8}
          aria-label="Ayuda"
          className="z-50 flex max-h-[min(36rem,var(--radix-popover-content-available-height))] w-96 max-w-[calc(100vw-1rem)] flex-col overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-md outline-none"
        >
          <h2 className="flex min-h-12 items-center border-b px-4 text-sm font-medium">Ayuda</h2>
          <Contenido onNavegar={() => setAbierta(false)} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
