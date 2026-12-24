import { Bell, Settings } from 'lucide-react'
import { Popover } from 'radix-ui'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { type Aviso, useAvisos, useAvisosSinLeer, useMarcarLeido } from '@/lib/avisos'
import { useFormato } from '@/lib/preferencias'
import { cn } from '@/lib/utils'

type PropsLista = { onAbrir: (aviso: Aviso) => void }

function Lista({ onAbrir }: PropsLista) {
  const formato = useFormato()
  const avisos = useAvisos()
  if (avisos.isPending) return <p className="p-4 text-sm">Cargando…</p>
  if (avisos.isError) {
    return (
      <p role="alert" className="p-4 text-sm">
        No pudimos cargar los avisos. Probá de nuevo en unos minutos.
      </p>
    )
  }
  const lista = avisos.data.pages.flatMap((pagina) => pagina.avisos)
  if (lista.length === 0) {
    return <p className="p-4 text-sm text-muted-foreground">No tenés avisos.</p>
  }

  return (
    <>
      <ul className="divide-y">
        {lista.map((aviso) => (
          <li key={aviso.id}>
            <Link
              to={aviso.ruta}
              onClick={() => onAbrir(aviso)}
              className="flex gap-3 px-4 py-3 text-sm outline-none hover:bg-muted focus-visible:bg-muted"
            >
              <span
                aria-hidden
                className={cn(
                  'mt-1.5 size-2 shrink-0 rounded-full',
                  !aviso.leido && 'bg-destructive',
                )}
              />
              <span className="grid min-w-0 gap-0.5">
                <span className={cn('wrap-anywhere', !aviso.leido && 'font-medium')}>
                  {!aviso.leido && <span className="sr-only">Sin leer: </span>}
                  {aviso.titulo}
                </span>
                <span className="wrap-anywhere text-muted-foreground">{aviso.mensaje}</span>
                <span className="text-xs text-muted-foreground">
                  {aviso.sucursal && `${aviso.sucursal} · `}
                  {formato.fecha(aviso.creadoEn, true)}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {avisos.hasNextPage && (
        <div className="border-t p-2">
          <Button
            variant="ghost"
            size="sm"
            className="w-full"
            disabled={avisos.isFetchingNextPage}
            onClick={() => avisos.fetchNextPage()}
          >
            Ver anteriores
          </Button>
        </div>
      )}
    </>
  )
}

// Campana de la barra superior con los avisos del sistema (HU-01-29).
export function CentroAvisos() {
  const [abierto, setAbierto] = useState(false)
  const { data: sinLeer = 0 } = useAvisosSinLeer()
  const marcar = useMarcarLeido()

  const abrir = (aviso: Aviso) => {
    if (!aviso.leido) marcar.mutate(aviso.id)
    setAbierto(false)
  }

  return (
    <Popover.Root open={abierto} onOpenChange={setAbierto}>
      <Popover.Trigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative shrink-0"
          aria-label={sinLeer ? `Avisos: ${sinLeer} sin leer` : 'Avisos'}
        >
          <Bell />
          {sinLeer > 0 && (
            <span
              aria-hidden
              className="absolute -top-0.5 -right-0.5 grid h-4 min-w-4 place-content-center rounded-full bg-red-600 px-1 text-[10px] leading-none font-medium text-white"
            >
              {sinLeer > 99 ? '99+' : sinLeer}
            </span>
          )}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={6}
          collisionPadding={8}
          aria-label="Avisos"
          className="z-50 flex max-h-[min(32rem,var(--radix-popover-content-available-height))] w-96 max-w-[calc(100vw-1rem)] flex-col overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-md outline-none"
        >
          <div className="flex min-h-12 items-center justify-between gap-2 border-b px-4 py-2">
            <h2 className="text-sm font-medium">Avisos</h2>
            <div className="flex items-center gap-1">
              {sinLeer > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={marcar.isPending}
                  onClick={() => marcar.mutate(undefined)}
                >
                  Marcar todos como leídos
                </Button>
              )}
              <Button asChild variant="ghost" size="icon-sm">
                <Link
                  to="/perfil/avisos"
                  aria-label="Preferencias de avisos"
                  title="Preferencias de avisos"
                  onClick={() => setAbierto(false)}
                >
                  <Settings />
                </Link>
              </Button>
            </div>
          </div>
          {marcar.isError && (
            <p role="alert" className="border-b px-4 py-2 text-sm text-destructive">
              No pudimos marcarlo como leído. Probá de nuevo.
            </p>
          )}
          <div className="overflow-y-auto">
            <Lista onAbrir={abrir} />
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
