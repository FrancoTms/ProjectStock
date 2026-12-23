import { Lock } from 'lucide-react'
import { NavLink } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { estadoDe, MENU } from '@/lib/menu'
import { usePermisos } from '@/lib/permisos'

type Props = { minimizado?: boolean; onNavegar?: () => void }

// Solo muestra lo que el rol puede usar y el plan incluye (HU-01-25). Ocultar es
// para orientar: cada ruta y cada pedido al backend se controlan igual.
export function MenuLateral({ minimizado = false, onNavegar }: Props) {
  const { puede, data } = usePermisos()
  const acceso = {
    puede,
    funciones: data?.plan?.funciones ?? [],
    esAdministrador: data?.rol?.esAdministrador ?? false,
  }

  const secciones = MENU.map((seccion) => ({
    ...seccion,
    items: seccion.items
      .map((item) => ({ item, estado: estadoDe(item, acceso) }))
      .filter(({ estado }) => estado !== 'oculto'),
  })).filter((seccion) => seccion.items.length > 0)

  return (
    <nav aria-label="Menú principal" className="grid gap-4">
      {secciones.map((seccion, i) => (
        <div key={seccion.titulo ?? i} className="grid gap-1">
          {seccion.titulo &&
            (minimizado ? (
              <hr className="mx-2 border-sidebar-border" />
            ) : (
              <p className="px-3 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                {seccion.titulo}
              </p>
            ))}
          {seccion.items.map(({ item, estado }) => {
            const bloqueado = estado === 'bloqueado'
            const Icono = item.icono
            return (
              <NavLink
                key={item.ruta}
                to={item.ruta}
                end
                onClick={onNavegar}
                title={minimizado || bloqueado ? tituloDe(item.titulo, bloqueado) : undefined}
                aria-label={bloqueado ? tituloDe(item.titulo, true) : undefined}
                className={({ isActive }) =>
                  cn(
                    'flex h-9 items-center gap-3 rounded-lg px-3 text-sm transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
                    minimizado && 'justify-center px-0',
                    isActive && 'bg-sidebar-accent font-medium text-sidebar-accent-foreground',
                    bloqueado && 'text-muted-foreground',
                  )
                }
              >
                <span className="relative">
                  <Icono className="size-4 shrink-0" aria-hidden />
                  {minimizado && bloqueado && (
                    <Lock className="absolute -right-2 -bottom-1 size-3" aria-hidden />
                  )}
                </span>
                {!minimizado && (
                  <>
                    <span className="flex-1 truncate">{item.titulo}</span>
                    {bloqueado && <Lock className="size-3.5" aria-hidden />}
                  </>
                )}
              </NavLink>
            )
          })}
        </div>
      ))}
    </nav>
  )
}

const tituloDe = (titulo: string, bloqueado: boolean) =>
  bloqueado ? `${titulo} (no lo incluye tu plan)` : titulo
