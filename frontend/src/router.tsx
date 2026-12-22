import { createBrowserRouter, Navigate } from 'react-router-dom'
import { RutaProtegida } from '@/components/RutaProtegida'
import { CrearEmpresaPage } from '@/pages/CrearEmpresaPage'
import { InicioPage } from '@/pages/InicioPage'
import { LoginPage } from '@/pages/LoginPage'
import { PanelPage } from '@/pages/PanelPage'
import { PerfilPage } from '@/pages/PerfilPage'
import { PlanesPage } from '@/pages/PlanesPage'
import { RecuperarPage } from '@/pages/RecuperarPage'
import { RegistroPage } from '@/pages/RegistroPage'
import { RestablecerPage } from '@/pages/RestablecerPage'

export const router = createBrowserRouter([
  { path: '/', element: <InicioPage /> },
  { path: '/planes', element: <PlanesPage /> },
  { path: '/registro', element: <RegistroPage /> },
  { path: '/login', element: <LoginPage /> },
  { path: '/recuperar', element: <RecuperarPage /> },
  { path: '/restablecer', element: <RestablecerPage /> },
  {
    element: <RutaProtegida />,
    children: [
      { path: '/panel', element: <PanelPage /> },
      { path: '/perfil', element: <PerfilPage /> },
      { path: '/empresa/nueva', element: <CrearEmpresaPage /> },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
])
