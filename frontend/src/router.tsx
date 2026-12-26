import type { ReactNode } from 'react'
import { createBrowserRouter, Navigate } from 'react-router-dom'
import { Layout } from '@/components/menu/Layout'
import { RutaConPermiso } from '@/components/RutaConPermiso'
import { RutaProtegida } from '@/components/RutaProtegida'
import { ITEMS_MENU } from '@/lib/menu'
import { AceptarInvitacionPage } from '@/pages/AceptarInvitacionPage'
import { ActividadPage } from '@/pages/ActividadPage'
import { ActualizarPreciosPage } from '@/pages/ActualizarPreciosPage'
import { AjusteVariosPage } from '@/pages/AjusteVariosPage'
import { AlertasStockPage } from '@/pages/AlertasStockPage'
import { CambiarPasswordInicialPage } from '@/pages/CambiarPasswordInicialPage'
import { CargaInicialPage } from '@/pages/CargaInicialPage'
import { CategoriasPage } from '@/pages/CategoriasPage'
import { CrearEmpresaPage } from '@/pages/CrearEmpresaPage'
import { DetalleProductoPage } from '@/pages/DetalleProductoPage'
import { EditarProductoPage } from '@/pages/EditarProductoPage'
import { EmpresaPage } from '@/pages/EmpresaPage'
import { ImportarProductosPage } from '@/pages/ImportarProductosPage'
import { EtiquetasPage } from '@/pages/EtiquetasPage'
import { HistorialPreciosPage } from '@/pages/HistorialPreciosPage'
import { InicioPage } from '@/pages/InicioPage'
import { InventarioPage } from '@/pages/InventarioPage'
import { LoginPage } from '@/pages/LoginPage'
import { MarcasPage } from '@/pages/MarcasPage'
import { MermasPage } from '@/pages/MermasPage'
import { MiPlanPage } from '@/pages/MiPlanPage'
import { MovimientosPage } from '@/pages/MovimientosPage'
import { NuevaTransferenciaPage } from '@/pages/NuevaTransferenciaPage'
import { NuevoProductoPage } from '@/pages/NuevoProductoPage'
import { NuevoRecuentoPage } from '@/pages/NuevoRecuentoPage'
import { PanelPage } from '@/pages/PanelPage'
import { PerfilPage } from '@/pages/PerfilPage'
import { PlanesPage } from '@/pages/PlanesPage'
import { EmpresaClientePage } from '@/pages/plataforma/EmpresaClientePage'
import { EmpresasClientesPage } from '@/pages/plataforma/EmpresasClientesPage'
import { EditarPlanPage } from '@/pages/plataforma/EditarPlanPage'
import { NuevaEmpresaPage } from '@/pages/plataforma/NuevaEmpresaPage'
import { PlanesPlataformaPage } from '@/pages/plataforma/PlanesPlataformaPage'
import { PlataformaLoginPage } from '@/pages/plataforma/PlataformaLoginPage'
import { PlataformaPage } from '@/pages/plataforma/PlataformaPage'
import { PorLlegarPage } from '@/pages/PorLlegarPage'
import { PreferenciasAvisosPage } from '@/pages/PreferenciasAvisosPage'
import { ProductosPage } from '@/pages/ProductosPage'
import { ProximamentePage } from '@/pages/ProximamentePage'
import { RecuentoPage } from '@/pages/RecuentoPage'
import { RecuentosPage } from '@/pages/RecuentosPage'
import { RecuperarPage } from '@/pages/RecuperarPage'
import { RegistrarMermaPage } from '@/pages/RegistrarMermaPage'
import { RegistroPage } from '@/pages/RegistroPage'
import { ReposicionPage } from '@/pages/ReposicionPage'
import { ReservasPage } from '@/pages/ReservasPage'
import { RestablecerPage } from '@/pages/RestablecerPage'
import { SesionesPage } from '@/pages/SesionesPage'
import { StockCriticoPage } from '@/pages/StockCriticoPage'
import { SucursalesPage } from '@/pages/SucursalesPage'
import { TransferenciaPage } from '@/pages/TransferenciaPage'
import { TransferenciasPage } from '@/pages/TransferenciasPage'
import { UsuariosPage } from '@/pages/UsuariosPage'
import { ValorizacionPage } from '@/pages/ValorizacionPage'
import { VencimientosPage } from '@/pages/VencimientosPage'
import { VerificarCorreoPage } from '@/pages/VerificarCorreoPage'

// Pantallas del menú ya programadas; las demás muestran "Próximamente".
const PANTALLAS: Record<string, ReactNode> = {
  '/panel': <PanelPage />,
  '/productos': <ProductosPage />,
  '/productos/categorias': <CategoriasPage />,
  '/productos/marcas': <MarcasPage />,
  '/stock': <InventarioPage />,
  '/stock/critico': <StockCriticoPage />,
  '/stock/movimientos': <MovimientosPage />,
  '/stock/transferencias': <TransferenciasPage />,
  '/stock/recuentos': <RecuentosPage />,
  '/stock/mermas': <MermasPage />,
  '/stock/reportes': <ValorizacionPage />,
  '/usuarios': <UsuariosPage />,
  '/empresa': <EmpresaPage />,
  '/sucursales': <SucursalesPage />,
  '/actividad': <ActividadPage />,
  '/plan': <MiPlanPage />,
}

export const router = createBrowserRouter([
  { path: '/', element: <InicioPage /> },
  { path: '/planes', element: <PlanesPage /> },
  { path: '/registro', element: <RegistroPage /> },
  { path: '/login', element: <LoginPage /> },
  { path: '/recuperar', element: <RecuperarPage /> },
  { path: '/restablecer', element: <RestablecerPage /> },
  { path: '/verificar', element: <VerificarCorreoPage /> },
  { path: '/invitacion', element: <AceptarInvitacionPage /> },
  // Panel interno del equipo de StockAI, con su propia sesión (HU-01-35).
  { path: '/plataforma/login', element: <PlataformaLoginPage /> },
  {
    path: '/plataforma',
    element: <PlataformaPage />,
    children: [
      { index: true, element: <EmpresasClientesPage /> },
      { path: 'empresas/nueva', element: <NuevaEmpresaPage /> },
      { path: 'empresas/:id', element: <EmpresaClientePage /> },
      { path: 'planes', element: <PlanesPlataformaPage /> },
      { path: 'planes/:codigo', element: <EditarPlanPage /> },
    ],
  },
  {
    element: <RutaProtegida />,
    children: [
      { path: '/cambiar-password', element: <CambiarPasswordInicialPage /> },
      { path: '/empresa/nueva', element: <CrearEmpresaPage /> },
      {
        element: <Layout />,
        children: [
          { path: '/perfil', element: <PerfilPage /> },
          { path: '/perfil/avisos', element: <PreferenciasAvisosPage /> },
          { path: '/sesiones', element: <SesionesPage /> },
          {
            path: '/productos/nuevo',
            element: (
              <RutaConPermiso permisos={['productos.ver', 'productos.editar']}>
                <NuevoProductoPage />
              </RutaConPermiso>
            ),
          },
          {
            path: '/productos/importar',
            element: (
              <RutaConPermiso permisos={['productos.ver', 'productos.editar']}>
                <ImportarProductosPage />
              </RutaConPermiso>
            ),
          },
          {
            path: '/productos/actualizar-precios',
            element: (
              <RutaConPermiso
                permisos={['productos.ver', 'productos.editar']}
                funcion="PRODUCTOS_AVANZADOS"
                descripcionFuncion="la actualización masiva de precios"
              >
                <ActualizarPreciosPage />
              </RutaConPermiso>
            ),
          },
          {
            path: '/productos/etiquetas',
            element: (
              <RutaConPermiso
                permisos={['productos.ver']}
                funcion="PRODUCTOS_AVANZADOS"
                descripcionFuncion="la impresión de etiquetas"
              >
                <EtiquetasPage />
              </RutaConPermiso>
            ),
          },
          {
            path: '/productos/:id',
            element: (
              <RutaConPermiso permisos={['productos.ver']}>
                <DetalleProductoPage />
              </RutaConPermiso>
            ),
          },
          {
            path: '/productos/:id/editar',
            element: (
              <RutaConPermiso permisos={['productos.ver', 'productos.editar']}>
                <EditarProductoPage />
              </RutaConPermiso>
            ),
          },
          {
            path: '/productos/:id/precios',
            element: (
              <RutaConPermiso
                permisos={['productos.ver', 'costos.ver']}
                funcion="PRODUCTOS_AVANZADOS"
                descripcionFuncion="el historial de precios"
              >
                <HistorialPreciosPage />
              </RutaConPermiso>
            ),
          },
          {
            path: '/stock/alertas',
            element: (
              <RutaConPermiso permisos={['stock.ver']}>
                <AlertasStockPage />
              </RutaConPermiso>
            ),
          },
          // Sin función del plan: si la empresa baja de plan, sus lotes siguen venciendo.
          {
            path: '/stock/vencimientos',
            element: (
              <RutaConPermiso permisos={['stock.ver']}>
                <VencimientosPage />
              </RutaConPermiso>
            ),
          },
          // Sin función del plan: si la empresa baja de plan, tiene que poder cancelarlas.
          {
            path: '/stock/reservas',
            element: (
              <RutaConPermiso permisos={['stock.ver']}>
                <ReservasPage />
              </RutaConPermiso>
            ),
          },
          {
            path: '/stock/por-llegar',
            element: (
              <RutaConPermiso permisos={['stock.ver']}>
                <PorLlegarPage />
              </RutaConPermiso>
            ),
          },
          {
            path: '/stock/reposicion',
            element: (
              <RutaConPermiso
                permisos={['stock.ver']}
                funcion="REPOSICION"
                descripcionFuncion="la lista de reposición"
              >
                <ReposicionPage />
              </RutaConPermiso>
            ),
          },
          {
            path: '/stock/inicial',
            element: (
              <RutaConPermiso permisos={['stock.ver', 'stock.ajustar']}>
                <CargaInicialPage />
              </RutaConPermiso>
            ),
          },
          {
            path: '/stock/ajuste',
            element: (
              <RutaConPermiso permisos={['stock.ver', 'stock.ajustar']}>
                <AjusteVariosPage />
              </RutaConPermiso>
            ),
          },
          {
            path: '/stock/transferencias/nueva',
            element: (
              <RutaConPermiso
                permisos={['stock.ver', 'stock.transferir']}
                funcion="TRANSFERENCIAS"
                descripcionFuncion="las transferencias entre sucursales"
              >
                <NuevaTransferenciaPage />
              </RutaConPermiso>
            ),
          },
          // Se abre también desde un movimiento, y se cierra aunque el plan ya no las incluya.
          {
            path: '/stock/transferencias/:id',
            element: (
              <RutaConPermiso permisos={['stock.ver']}>
                <TransferenciaPage />
              </RutaConPermiso>
            ),
          },
          {
            path: '/stock/recuentos/nuevo',
            element: (
              <RutaConPermiso
                permisos={['recuentos.hacer']}
                funcion="CONTROL_INVENTARIO"
                descripcionFuncion="los recuentos de inventario"
              >
                <NuevoRecuentoPage />
              </RutaConPermiso>
            ),
          },
          {
            path: '/stock/recuentos/:id',
            element: (
              <RutaConPermiso
                permisos={['recuentos.hacer']}
                funcion="CONTROL_INVENTARIO"
                descripcionFuncion="los recuentos de inventario"
              >
                <RecuentoPage />
              </RutaConPermiso>
            ),
          },
          {
            path: '/stock/mermas/nueva',
            element: (
              <RutaConPermiso
                permisos={['stock.ver', 'stock.ajustar']}
                funcion="CONTROL_INVENTARIO"
                descripcionFuncion="el registro de mermas"
              >
                <RegistrarMermaPage />
              </RutaConPermiso>
            ),
          },
          // Cada pantalla del menú controla el permiso y el plan, también si se
          // entra escribiendo la dirección (HU-01-25).
          ...ITEMS_MENU.map((item) => ({
            path: item.ruta,
            element: (
              <RutaConPermiso
                permisos={item.permisos}
                funcion={item.funcion}
                descripcionFuncion={item.descripcionFuncion}
              >
                {PANTALLAS[item.ruta] ?? <ProximamentePage item={item} />}
              </RutaConPermiso>
            ),
          })),
        ],
      },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
])
