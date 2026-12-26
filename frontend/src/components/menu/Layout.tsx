import { Menu, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react'
import { useState } from 'react'
import { Link, Outlet } from 'react-router-dom'
import { AvisoVencimiento } from '@/components/AvisoVencimiento'
import { AvisoVerificacion } from '@/components/AvisoVerificacion'
import { Ayuda } from '@/components/menu/Ayuda'
import { BuscadorGlobal } from '@/components/menu/BuscadorGlobal'
import { CentroAvisos } from '@/components/menu/CentroAvisos'
import { MenuLateral } from '@/components/menu/MenuLateral'
import { MenuUsuario } from '@/components/menu/MenuUsuario'
import { SelectorSucursal } from '@/components/menu/SelectorSucursal'
import { Button } from '@/components/ui/button'
import { useEmpresaActual, useLogoEmpresa } from '@/lib/empresa'
import { useUsuarioActual } from '@/lib/usuario'
import { cn } from '@/lib/utils'

// La preferencia queda en este navegador.
const CLAVE_MINIMIZADO = 'stockai.menu-minimizado'

const Marca = ({ corta = false }: { corta?: boolean }) => (
  <Link to="/panel" className="font-semibold tracking-tight">
    {corta ? 'S' : 'StockAI'}
  </Link>
)

// Menú lateral, barra superior y menú de usuario de las pantallas con sesión.
export function Layout() {
  const [minimizado, setMinimizado] = useState(() => localStorage.getItem(CLAVE_MINIMIZADO) === '1')
  // En pantallas chicas el menú se abre encima del contenido.
  const [abierto, setAbierto] = useState(false)
  const usuario = useUsuarioActual()
  const empresa = useEmpresaActual(!!usuario.data?.negocioId)
  const logo = useLogoEmpresa(!!usuario.data?.negocioId)

  const alternarMinimizado = () => {
    const nuevo = !minimizado
    localStorage.setItem(CLAVE_MINIMIZADO, nuevo ? '1' : '0')
    setMinimizado(nuevo)
  }
  const cerrar = () => setAbierto(false)

  return (
    <div className="flex min-h-svh bg-muted/40">
      <aside
        className={cn(
          'sticky top-0 hidden h-svh shrink-0 flex-col border-r bg-sidebar text-sidebar-foreground transition-[width] md:flex',
          minimizado ? 'w-16' : 'w-60',
        )}
      >
        <div className={cn('flex h-14 items-center px-5', minimizado && 'justify-center px-0')}>
          <Marca corta={minimizado} />
        </div>
        <div className="flex-1 overflow-y-auto px-2 py-2">
          <MenuLateral minimizado={minimizado} />
        </div>
        <div className={cn('border-t p-2', minimizado && 'flex justify-center')}>
          <Button
            variant="ghost"
            size={minimizado ? 'icon' : 'default'}
            className={cn(!minimizado && 'w-full justify-start gap-3 px-3')}
            onClick={alternarMinimizado}
            aria-label={minimizado ? 'Expandir el menú' : 'Minimizar el menú'}
            title={minimizado ? 'Expandir el menú' : undefined}
          >
            {minimizado ? <PanelLeftOpen /> : <PanelLeftClose />}
            {!minimizado && 'Minimizar'}
          </Button>
        </div>
      </aside>

      {abierto && (
        <div
          className="fixed inset-0 z-40 md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menú principal"
          onKeyDown={(e) => e.key === 'Escape' && cerrar()}
        >
          <div className="absolute inset-0 bg-black/40" onClick={cerrar} aria-hidden />
          <aside className="relative flex h-full w-64 flex-col bg-sidebar text-sidebar-foreground shadow-lg">
            <div className="flex h-14 items-center justify-between px-5">
              <Marca />
              <Button
                variant="ghost"
                size="icon"
                onClick={cerrar}
                aria-label="Cerrar el menú"
                autoFocus
              >
                <X />
              </Button>
            </div>
            <div className="flex-1 overflow-y-auto px-2 py-2">
              <MenuLateral onNavegar={cerrar} />
            </div>
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-1.5 border-b bg-background px-3 sm:gap-3 sm:px-4">
          <Button
            variant="ghost"
            size="icon"
            className="md:hidden"
            onClick={() => setAbierto(true)}
            aria-label="Abrir el menú"
            aria-expanded={abierto}
          >
            <Menu />
          </Button>
          {logo.data && (
            <img src={logo.data} alt="" className="size-8 shrink-0 rounded object-contain" />
          )}
          {/* En el celular el lugar queda para el selector de sucursal. */}
          <div className="min-w-0 flex-1 truncate text-sm">
            {empresa.data && (
              <span className="hidden sm:inline">
                <span className="font-medium">{empresa.data.nombre}</span>
                {empresa.data.suscripcion && (
                  <span className="text-muted-foreground">
                    {' '}
                    · Plan {empresa.data.suscripcion.plan.nombre}
                  </span>
                )}
              </span>
            )}
          </div>
          {usuario.data?.negocioId && <BuscadorGlobal />}
          {usuario.data?.negocioId && <SelectorSucursal />}
          {usuario.data?.negocioId && <CentroAvisos />}
          <Ayuda />
          <MenuUsuario />
        </header>
        <main className="flex-1">
          {usuario.data && !usuario.data.emailVerificado && (
            <div className="px-6 pt-6">
              <AvisoVerificacion usuario={usuario.data} />
            </div>
          )}
          {empresa.data?.suscripcion &&
            empresa.data.suscripcion.vencimiento.situacion !== 'AL_DIA' && (
              <div className="px-6 pt-6 empty:hidden">
                <AvisoVencimiento vencimiento={empresa.data.suscripcion.vencimiento} />
              </div>
            )}
          <Outlet />
        </main>
      </div>
    </div>
  )
}
