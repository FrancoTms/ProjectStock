// Funciones que dependen del plan. Qué plan incluye cada una se lee de la base
// (planes.funciones), no de acá. Lo que está en los tres planes no se controla.
// El texto completa el mensaje "Tu plan Básico no incluye …".
export const FUNCIONES = {
  // Administración
  PERMISOS_EMPLEADO: 'los permisos de la cuenta de empleado',
  ROL_ENCARGADO: 'el rol Encargado',
  CUENTAS_INDIVIDUALES: 'una cuenta propia para cada empleado',
  ROLES_PERSONALIZADOS: 'los roles personalizados',
  INVITACIONES: 'las invitaciones por correo',
  GRAFICOS_PANEL: 'los gráficos del panel general',
  REGISTRO_ACTIVIDAD: 'el registro de actividad',
  // Stock
  PRODUCTOS_AVANZADOS:
    'historial de precios, precios masivos, etiquetas, bultos, variantes y combos',
  CONTROL_INVENTARIO: 'recuentos, mermas, lotes y vencimientos',
  REPOSICION: 'reposición, productos por llegar y reservas',
  REPORTE_VALORIZACION: 'el reporte de valorización del inventario',
  REPORTE_ROTACION: 'el reporte de rotación del inventario',
  TRANSFERENCIAS: 'las transferencias entre sucursales',
  // Compra y venta
  COMPRAS_AVANZADAS:
    'órdenes de compra, recepción parcial, devoluciones y cuentas a pagar',
  VENTAS_AVANZADAS:
    'venta en cuenta corriente, presupuestos, listas de precios y devoluciones',
  HISTORIAL_CAJA: 'el historial de cierres de caja',
  VARIAS_CAJAS: 'varias cajas por sucursal',
  GASTOS_RECURRENTES: 'gastos recurrentes y avisos de vencimiento',
  REPORTES_VENTAS: 'los reportes de ventas',
  COMPARACION_SUCURSALES: 'la comparación entre sucursales',
  FACTURACION_ELECTRONICA: 'la facturación electrónica',
  PROMOCIONES_QR: 'promociones y cobro con QR integrado',
  // Clientes
  CLIENTES_AVANZADOS:
    'etiquetas, notas, contactos y condiciones comerciales de clientes',
  CUENTA_CORRIENTE_CLIENTES: 'la cuenta corriente de clientes',
  CLIENTES_FRECUENTES: 'los clientes frecuentes e inactivos',
  FIDELIZACION: 'el programa de puntos y las campañas por correo',
} as const;

export type Funcion = keyof typeof FUNCIONES;
