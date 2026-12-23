import type { ReactNode } from 'react'
import { Outlet } from 'react-router-dom'
import { AccesoDenegado } from '@/components/AccesoDenegado'
import { FuncionNoIncluida } from '@/components/FuncionNoIncluida'
import { usePermisos } from '@/lib/permisos'

type Props = {
  permisos?: string[]
  // Función del plan que hace falta, y su texto para el aviso.
  funcion?: string
  descripcionFuncion?: string
  children?: ReactNode
}

// Va dentro de RutaProtegida: la sesión ya está.
export function RutaConPermiso({ permisos = [], funcion, descripcionFuncion, children }: Props) {
  const { puede, data, isPending, isError } = usePermisos()
  if (isPending) return <p className="p-6">Cargando…</p>
  if (isError) {
    return (
      <p role="alert" className="p-6">
        No pudimos cargar tus permisos. Probá recargar la página.
      </p>
    )
  }
  if (!puede(...permisos)) return <AccesoDenegado />
  if (funcion && !data.plan?.funciones.includes(funcion)) {
    return (
      <FuncionNoIncluida
        plan={data.plan?.nombre}
        descripcion={descripcionFuncion ?? 'esta función'}
        esAdministrador={data.rol?.esAdministrador ?? false}
      />
    )
  }
  return children ?? <Outlet />
}
