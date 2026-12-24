// Catálogo inicial de planes (hoja "Planes" del Product Backlog).
// Lo carga el seed; después los precios, límites y funciones se cambian desde el
// panel de StockAI (HU-01-45).

import type { Funcion } from './funciones.js';

// Toda empresa arranca con este plan. Uno superior queda solicitado hasta que
// StockAI lo active (HU-01-36).
export const PLAN_INICIAL = 'BASICO';

export type Caracteristica = { titulo: string; valor: string };

export type DatosPlan = {
  codigo: string;
  nombre: string;
  descripcion: string;
  precioMensual: string | null;
  usuariosDescripcion: string;
  maxUsuarios: number | null;
  maxAdministradores: number | null;
  maxSucursales: number | null;
  caracteristicas: Caracteristica[];
  funciones: Funcion[];
  orden: number;
};

const FUNCIONES_INTERMEDIO: Funcion[] = [
  'PERMISOS_EMPLEADO',
  'GRAFICOS_PANEL',
  'PRODUCTOS_AVANZADOS',
  'CONTROL_INVENTARIO',
  'REPOSICION',
  'REPORTE_VALORIZACION',
  'COMPRAS_AVANZADAS',
  'VENTAS_AVANZADAS',
  'HISTORIAL_CAJA',
  'GASTOS_RECURRENTES',
  'REPORTES_VENTAS',
  'FACTURACION_ELECTRONICA',
  'CLIENTES_AVANZADOS',
  'CUENTA_CORRIENTE_CLIENTES',
  'CLIENTES_FRECUENTES',
];

const FUNCIONES_COMPLETO: Funcion[] = [
  ...FUNCIONES_INTERMEDIO,
  'ROL_ENCARGADO',
  'CUENTAS_INDIVIDUALES',
  'ROLES_PERSONALIZADOS',
  'INVITACIONES',
  'REGISTRO_ACTIVIDAD',
  'REPORTE_ROTACION',
  'TRANSFERENCIAS',
  'VARIAS_CAJAS',
  'COMPARACION_SUCURSALES',
  'PROMOCIONES_QR',
  'FIDELIZACION',
];

export const CATALOGO_PLANES: DatosPlan[] = [
  {
    codigo: 'BASICO',
    nombre: 'Básico',
    descripcion: 'Para un negocio atendido por una sola persona.',
    precioMensual: null,
    usuariosDescripcion: '1 usuario único',
    maxUsuarios: 1,
    maxAdministradores: 1,
    maxSucursales: 1,
    caracteristicas: [
      { titulo: 'Administradores', valor: 'El único usuario (Dueño)' },
      { titulo: 'Empleados', valor: 'No incluye' },
      {
        titulo: 'Se sabe qué persona hizo cada acción',
        valor: 'Sí, hay una sola',
      },
      { titulo: 'Sucursales', valor: '1' },
      { titulo: 'Roles y permisos', valor: 'No necesita' },
      {
        titulo: 'Productos, precios, código de barras e importación',
        valor: 'Sí',
      },
      { titulo: 'Stock, ajustes, historial y alertas de mínimo', valor: 'Sí' },
      { titulo: 'Panel general', valor: 'Indicadores' },
      {
        titulo: 'Precios masivos, etiquetas, bultos, variantes y combos',
        valor: 'No',
      },
      { titulo: 'Recuentos, mermas, lotes y vencimientos', valor: 'No' },
      { titulo: 'Reposición, productos por llegar y reservas', valor: 'No' },
      { titulo: 'Reportes de inventario', valor: 'No' },
      { titulo: 'Registro de actividad', valor: 'No' },
      {
        titulo: 'Ventas, cobros, comprobante no fiscal y anulaciones',
        valor: 'Sí',
      },
      {
        titulo: 'Compras y proveedores',
        valor: 'Registro, costos e historial',
      },
      {
        titulo:
          'Venta en cuenta corriente, presupuestos, listas de precios y devoluciones',
        valor: 'No',
      },
      { titulo: 'Caja', valor: '1 caja: apertura y cierre' },
      { titulo: 'Gastos', valor: 'Registro por categoría' },
      {
        titulo: 'Ganancias y reportes de ventas',
        valor: 'Ganancia y resultado del período',
      },
      { titulo: 'Facturación electrónica (ARCA)', valor: 'No' },
      { titulo: 'Promociones y cobro con QR integrado', valor: 'No' },
      {
        titulo: 'Clientes e historial de compras',
        valor: 'Sí, con importación y exportación',
      },
      { titulo: 'Cuenta corriente de clientes', valor: 'No' },
      { titulo: 'Clientes frecuentes e inactivos', valor: 'No' },
      { titulo: 'Programa de puntos y campañas por correo', valor: 'No' },
      { titulo: 'Inteligencia Artificial', valor: 'A definir en MOD-05' },
    ],
    funciones: [],
    orden: 1,
  },
  {
    codigo: 'INTERMEDIO',
    nombre: 'Intermedio',
    descripcion:
      'Para un negocio con dueño y personal que comparte una cuenta.',
    precioMensual: null,
    usuariosDescripcion: '2 cuentas: administrador y empleado',
    maxUsuarios: 2,
    maxAdministradores: 1,
    maxSucursales: 1,
    caracteristicas: [
      { titulo: 'Administradores', valor: '1 (Dueño)' },
      { titulo: 'Empleados', valor: '1 cuenta compartida por el personal' },
      {
        titulo: 'Se sabe qué persona hizo cada acción',
        valor: 'No, el personal figura como "Empleado"',
      },
      { titulo: 'Sucursales', valor: '1' },
      {
        titulo: 'Roles y permisos',
        valor: 'Permisos de la cuenta de empleado',
      },
      {
        titulo: 'Productos, precios, código de barras e importación',
        valor: 'Sí',
      },
      { titulo: 'Stock, ajustes, historial y alertas de mínimo', valor: 'Sí' },
      { titulo: 'Panel general', valor: 'Indicadores y gráficos' },
      {
        titulo: 'Precios masivos, etiquetas, bultos, variantes y combos',
        valor: 'Sí',
      },
      { titulo: 'Recuentos, mermas, lotes y vencimientos', valor: 'Sí' },
      { titulo: 'Reposición, productos por llegar y reservas', valor: 'Sí' },
      { titulo: 'Reportes de inventario', valor: 'Valorización' },
      { titulo: 'Registro de actividad', valor: 'No' },
      {
        titulo: 'Ventas, cobros, comprobante no fiscal y anulaciones',
        valor: 'Sí',
      },
      {
        titulo: 'Compras y proveedores',
        valor:
          'Suma órdenes, recepción parcial, devoluciones y cuentas a pagar',
      },
      {
        titulo:
          'Venta en cuenta corriente, presupuestos, listas de precios y devoluciones',
        valor: 'Sí',
      },
      { titulo: 'Caja', valor: '1 caja, con historial de cierres' },
      { titulo: 'Gastos', valor: 'Suma recurrentes y avisos de vencimiento' },
      {
        titulo: 'Ganancias y reportes de ventas',
        valor: 'Suma reportes de ventas',
      },
      { titulo: 'Facturación electrónica (ARCA)', valor: 'Sí' },
      { titulo: 'Promociones y cobro con QR integrado', valor: 'No' },
      {
        titulo: 'Clientes e historial de compras',
        valor: 'Suma etiquetas, notas, contactos y condiciones comerciales',
      },
      {
        titulo: 'Cuenta corriente de clientes',
        valor: 'Pagos, estado de cuenta, deudores y recordatorios',
      },
      { titulo: 'Clientes frecuentes e inactivos', valor: 'Sí' },
      { titulo: 'Programa de puntos y campañas por correo', valor: 'No' },
      { titulo: 'Inteligencia Artificial', valor: 'A definir en MOD-05' },
    ],
    funciones: FUNCIONES_INTERMEDIO,
    orden: 2,
  },
  {
    codigo: 'COMPLETO',
    nombre: 'Completo',
    descripcion: 'Para negocios con equipo y varias sucursales.',
    precioMensual: null,
    usuariosDescripcion: 'Varios, cada uno con cuenta propia',
    maxUsuarios: null, // sin límite
    maxAdministradores: null,
    maxSucursales: null,
    caracteristicas: [
      { titulo: 'Administradores', valor: 'Varios' },
      { titulo: 'Empleados', valor: 'Los que se agreguen, con cuenta propia' },
      { titulo: 'Se sabe qué persona hizo cada acción', valor: 'Sí' },
      { titulo: 'Sucursales', valor: 'Varias, con transferencias entre ellas' },
      { titulo: 'Roles y permisos', valor: 'Encargado y roles personalizados' },
      {
        titulo: 'Productos, precios, código de barras e importación',
        valor: 'Sí',
      },
      { titulo: 'Stock, ajustes, historial y alertas de mínimo', valor: 'Sí' },
      { titulo: 'Panel general', valor: 'Indicadores y gráficos' },
      {
        titulo: 'Precios masivos, etiquetas, bultos, variantes y combos',
        valor: 'Sí',
      },
      { titulo: 'Recuentos, mermas, lotes y vencimientos', valor: 'Sí' },
      { titulo: 'Reposición, productos por llegar y reservas', valor: 'Sí' },
      { titulo: 'Reportes de inventario', valor: 'Valorización y rotación' },
      { titulo: 'Registro de actividad', valor: 'Sí' },
      {
        titulo: 'Ventas, cobros, comprobante no fiscal y anulaciones',
        valor: 'Sí',
      },
      { titulo: 'Compras y proveedores', valor: 'Igual que Intermedio' },
      {
        titulo:
          'Venta en cuenta corriente, presupuestos, listas de precios y devoluciones',
        valor: 'Sí',
      },
      { titulo: 'Caja', valor: 'Varias cajas por sucursal' },
      { titulo: 'Gastos', valor: 'Igual que Intermedio' },
      {
        titulo: 'Ganancias y reportes de ventas',
        valor: 'Suma comparación entre sucursales',
      },
      { titulo: 'Facturación electrónica (ARCA)', valor: 'Sí' },
      { titulo: 'Promociones y cobro con QR integrado', valor: 'Sí' },
      {
        titulo: 'Clientes e historial de compras',
        valor: 'Igual que Intermedio',
      },
      { titulo: 'Cuenta corriente de clientes', valor: 'Igual que Intermedio' },
      { titulo: 'Clientes frecuentes e inactivos', valor: 'Sí' },
      { titulo: 'Programa de puntos y campañas por correo', valor: 'Sí' },
      { titulo: 'Inteligencia Artificial', valor: 'A definir en MOD-05' },
    ],
    funciones: FUNCIONES_COMPLETO,
    orden: 3,
  },
];
