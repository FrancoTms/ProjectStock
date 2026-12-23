import { Outlet } from 'react-router-dom'
import { AccesoDenegado } from '@/components/AccesoDenegado'
import { usePermisos } from '@/lib/permisos'

// Va dentro de RutaProtegida: la sesión ya está.
export function RutaConPermiso({ permisos }: { permisos: string[] }) {
  const { puede, isPending, isError } = usePermisos()
  if (isPending) return <p className="p-6">Cargando…</p>
  if (isError) {
    return (
      <p role="alert" className="p-6">
        No pudimos cargar tus permisos. Probá recargar la página.
      </p>
    )
  }
  return puede(...permisos) ? <Outlet /> : <AccesoDenegado />
}
