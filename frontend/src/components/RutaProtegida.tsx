import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useToken } from '@/lib/sesion'
import { useUsuarioActual } from '@/lib/usuario'
import { EmpresaSuspendidaPage } from '@/pages/EmpresaSuspendidaPage'

const CAMBIO_PASSWORD = '/cambiar-password'

export function RutaProtegida() {
  return useToken() ? <ConSesion /> : <Navigate to="/login" replace />
}

// Con la contraseña inicial, lo único disponible es cambiarla (HU-01-13). El
// backend igual rechaza todo lo demás.
function ConSesion() {
  const { pathname } = useLocation()
  const usuario = useUsuarioActual()
  if (usuario.isPending) return <p className="p-6">Cargando…</p>
  const estado = usuario.data?.estadoEmpresa
  if (estado === 'SUSPENDIDO' || estado === 'BAJA') {
    return (
      <EmpresaSuspendidaPage
        baja={estado === 'BAJA'}
        reversibleHasta={usuario.data?.bajaReversibleHasta}
      />
    )
  }
  if (usuario.data?.passwordInicial && pathname !== CAMBIO_PASSWORD) {
    return <Navigate to={CAMBIO_PASSWORD} replace />
  }
  return <Outlet />
}
