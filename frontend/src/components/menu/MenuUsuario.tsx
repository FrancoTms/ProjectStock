import { ChevronDown, LogOut, MonitorSmartphone, UserRound } from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import { Link } from 'react-router-dom'
import { usePermisos } from '@/lib/permisos'
import { useCerrarSesion, useUsuarioActual } from '@/lib/usuario'

const OPCION =
  'flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none select-none data-highlighted:bg-muted data-disabled:pointer-events-none data-disabled:opacity-50'

export function MenuUsuario() {
  const usuario = useUsuarioActual()
  const { data } = usePermisos()
  const logout = useCerrarSesion()
  const nombre = usuario.data?.nombre ?? ''

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger className="flex items-center gap-2 rounded-lg px-2 py-1 text-sm outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 aria-expanded:bg-muted">
        <span
          aria-hidden
          className="grid size-7 place-content-center rounded-full bg-primary text-xs font-medium text-primary-foreground"
        >
          {nombre.charAt(0).toUpperCase()}
        </span>
        <span className="hidden max-w-40 truncate sm:inline">{nombre}</span>
        <ChevronDown className="size-4 text-muted-foreground" aria-hidden />
        <span className="sr-only">Menú de usuario</span>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={6}
          className="z-50 grid min-w-56 gap-1 rounded-lg border bg-popover p-1 text-popover-foreground shadow-md"
        >
          <div className="px-2 py-1.5">
            <p className="truncate text-sm font-medium">{nombre}</p>
            <p className="truncate text-xs text-muted-foreground">{usuario.data?.email}</p>
            {data?.rol && <p className="text-xs text-muted-foreground">{data.rol.nombre}</p>}
          </div>
          <DropdownMenu.Separator className="-mx-1 h-px bg-border" />
          <DropdownMenu.Item asChild className={OPCION}>
            <Link to="/perfil">
              <UserRound className="size-4" aria-hidden />
              Mi perfil
            </Link>
          </DropdownMenu.Item>
          <DropdownMenu.Item asChild className={OPCION}>
            <Link to="/sesiones">
              <MonitorSmartphone className="size-4" aria-hidden />
              Sesiones activas
            </Link>
          </DropdownMenu.Item>
          <DropdownMenu.Item
            className={OPCION}
            disabled={logout.isPending}
            onSelect={() => logout.mutate()}
          >
            <LogOut className="size-4" aria-hidden />
            Cerrar sesión
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
