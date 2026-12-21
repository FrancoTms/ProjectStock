import { createBrowserRouter, Navigate } from 'react-router-dom'
import { RutaProtegida } from '@/components/RutaProtegida'
import { InicioPage } from '@/pages/InicioPage'
import { LoginPage } from '@/pages/LoginPage'
import { PanelPage } from '@/pages/PanelPage'
import { RegistroPage } from '@/pages/RegistroPage'

export const router = createBrowserRouter([
  { path: '/', element: <InicioPage /> },
  { path: '/registro', element: <RegistroPage /> },
  { path: '/login', element: <LoginPage /> },
  {
    element: <RutaProtegida />,
    children: [{ path: '/panel', element: <PanelPage /> }],
  },
  { path: '*', element: <Navigate to="/" replace /> },
])