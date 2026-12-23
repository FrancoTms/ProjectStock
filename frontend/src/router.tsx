import { createBrowserRouter, Navigate } from 'react-router-dom'
import { RutaConPermiso } from '@/components/RutaConPermiso'
import { RutaProtegida } from '@/components/RutaProtegida'
import { CambiarPasswordInicialPage } from '@/pages/CambiarPasswordInicialPage'
import { CrearEmpresaPage } from '@/pages/CrearEmpresaPage'
import { InicioPage } from '@/pages/InicioPage'
import { LoginPage } from '@/pages/LoginPage'
import { PanelPage } from '@/pages/PanelPage'
import { PerfilPage } from '@/pages/PerfilPage'
import { PlanesPage } from '@/pages/PlanesPage'
import { RecuperarPage } from '@/pages/RecuperarPage'
import { RegistroPage } from '@/pages/RegistroPage'
import { RestablecerPage } from '@/pages/RestablecerPage'
import { UsuariosPage } from '@/pages/UsuariosPage'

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
      { path: '/cambiar-password', element: <CambiarPasswordInicialPage /> },
      { path: '/perfil', element: <PerfilPage /> },
      { path: '/empresa/nueva', element: <CrearEmpresaPage /> },
      {
        element: <RutaConPermiso permisos={['usuarios.ver']} />,
        children: [{ path: '/usuarios', element: <UsuariosPage /> }],
      },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
])
