import { createBrowserRouter, Navigate } from 'react-router-dom'
import { InicioPage } from '@/pages/InicioPage'

export const router = createBrowserRouter([
  { path: '/', element: <InicioPage /> },
  { path: '*', element: <Navigate to="/" replace /> },
])