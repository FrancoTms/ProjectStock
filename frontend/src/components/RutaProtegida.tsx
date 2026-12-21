import { Navigate, Outlet } from 'react-router-dom'
import { useToken } from '@/lib/sesion'

export function RutaProtegida() {
  return useToken() ? <Outlet /> : <Navigate to="/login" replace />
}
