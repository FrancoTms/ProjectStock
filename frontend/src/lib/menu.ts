import type { LucideIcon } from 'lucide-react'
import {
  ArrowDownUp,
  ArrowLeftRight,
  Award,
  Boxes,
  Building2,
  ChartColumn,
  ChartLine,
  ClipboardList,
  Contact,
  CreditCard,
  History,
  LayoutDashboard,
  Package,
  Receipt,
  ShoppingCart,
  Store,
  Tags,
  Trash2,
  TriangleAlert,
  Truck,
  Users,
  Wallet,
} from 'lucide-react'

export type ItemMenu = {
  titulo: string
  ruta: string
  icono: LucideIcon
  // Permisos del rol para verlo. Sin permisos, lo ve cualquiera con sesión.
  permisos?: string[]
  // Función del plan (backend/src/planes/funciones.ts). Si el plan no la incluye,
  // el Dueño y los administradores la ven con candado y los demás no la ven.
  funcion?: string
  // Qué completa "Tu plan … no incluye …".
  descripcionFuncion?: string
  // Todavía no programada: abre la pantalla "Próximamente".
  proximamente?: boolean
}

export type SeccionMenu = { titulo?: string; items: ItemMenu[] }

// Menú principal (HU-01-25). Para sumar una pantalla, agregala acá y en router.tsx.
export const MENU: SeccionMenu[] = [
  { items: [{ titulo: 'Panel', ruta: '/panel', icono: LayoutDashboard }] },
  {
    titulo: 'Stock',
    items: [
      {
        titulo: 'Productos',
        ruta: '/productos',
        icono: Package,
        permisos: ['productos.ver'],
      },
      {
        titulo: 'Categorías',
        ruta: '/productos/categorias',
        icono: Tags,
        permisos: ['productos.ver', 'categorias.gestionar'],
      },
      {
        titulo: 'Marcas',
        ruta: '/productos/marcas',
        icono: Award,
        permisos: ['productos.ver', 'productos.editar'],
      },
      {
        titulo: 'Inventario',
        ruta: '/stock',
        icono: Boxes,
        permisos: ['stock.ver'],
      },
      {
        titulo: 'Stock crítico',
        ruta: '/stock/critico',
        icono: TriangleAlert,
        permisos: ['stock.ver'],
      },
      {
        titulo: 'Movimientos',
        ruta: '/stock/movimientos',
        icono: ArrowDownUp,
        permisos: ['stock.ver'],
      },
      {
        titulo: 'Transferencias',
        ruta: '/stock/transferencias',
        icono: ArrowLeftRight,
        permisos: ['stock.ver', 'stock.transferir'],
        funcion: 'TRANSFERENCIAS',
        descripcionFuncion: 'las transferencias entre sucursales',
      },
      {
        titulo: 'Recuentos',
        ruta: '/stock/recuentos',
        icono: ClipboardList,
        permisos: ['recuentos.hacer'],
        funcion: 'CONTROL_INVENTARIO',
        descripcionFuncion: 'los recuentos de inventario',
      },
      {
        titulo: 'Mermas',
        ruta: '/stock/mermas',
        icono: Trash2,
        permisos: ['stock.reportes'],
        funcion: 'CONTROL_INVENTARIO',
        descripcionFuncion: 'el registro de mermas',
      },
      {
        titulo: 'Reportes de inventario',
        ruta: '/stock/reportes',
        icono: ChartColumn,
        permisos: ['stock.reportes', 'costos.ver'],
        funcion: 'REPORTE_VALORIZACION',
        descripcionFuncion: 'el reporte de valorización del inventario',
      },
    ],
  },
  {
    titulo: 'Compra y venta',
    items: [
      {
        titulo: 'Ventas',
        ruta: '/ventas',
        icono: ShoppingCart,
        permisos: ['ventas.registrar'],
        proximamente: true,
      },
      {
        titulo: 'Compras',
        ruta: '/compras',
        icono: Truck,
        permisos: ['compras.registrar'],
        proximamente: true,
      },
      {
        titulo: 'Caja',
        ruta: '/caja',
        icono: Wallet,
        permisos: ['caja.operar'],
        proximamente: true,
      },
      {
        titulo: 'Gastos',
        ruta: '/gastos',
        icono: Receipt,
        permisos: ['gastos.registrar'],
        proximamente: true,
      },
      {
        titulo: 'Reportes de ventas',
        ruta: '/ventas/reportes',
        icono: ChartLine,
        permisos: ['ventas.reportes'],
        funcion: 'REPORTES_VENTAS',
        descripcionFuncion: 'los reportes de ventas',
        proximamente: true,
      },
    ],
  },
  {
    titulo: 'Clientes',
    items: [
      {
        titulo: 'Clientes',
        ruta: '/clientes',
        icono: Contact,
        permisos: ['clientes.ver'],
        proximamente: true,
      },
    ],
  },
  {
    titulo: 'Administración',
    items: [
      {
        titulo: 'Usuarios y roles',
        ruta: '/usuarios',
        icono: Users,
        permisos: ['usuarios.ver'],
      },
      {
        titulo: 'Sucursales',
        ruta: '/sucursales',
        icono: Store,
        permisos: ['sucursales.gestionar'],
      },
      {
        titulo: 'Empresa',
        ruta: '/empresa',
        icono: Building2,
        permisos: ['empresa.editar'],
      },
      {
        titulo: 'Registro de actividad',
        ruta: '/actividad',
        icono: History,
        permisos: ['auditoria.ver'],
        funcion: 'REGISTRO_ACTIVIDAD',
        descripcionFuncion: 'el registro de actividad',
      },
      {
        titulo: 'Mi plan',
        ruta: '/plan',
        icono: CreditCard,
        permisos: ['plan.gestionar'],
      },
    ],
  },
]

export const ITEMS_MENU = MENU.flatMap((seccion) => seccion.items)

export type EstadoItem = 'visible' | 'bloqueado' | 'oculto'

type Acceso = {
  puede: (...permisos: string[]) => boolean
  funciones: string[]
  esAdministrador: boolean
}

export function estadoDe(
  item: ItemMenu,
  { puede, funciones, esAdministrador }: Acceso,
): EstadoItem {
  if (item.permisos && !puede(...item.permisos)) return 'oculto'
  if (item.funcion && !funciones.includes(item.funcion)) {
    return esAdministrador ? 'bloqueado' : 'oculto'
  }
  return 'visible'
}
