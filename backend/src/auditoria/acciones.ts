export const MODULOS = {
  USUARIOS: 'Usuarios',
  ROLES: 'Roles y permisos',
  EMPRESA: 'Empresa',
  SUCURSALES: 'Sucursales',
  PRODUCTOS: 'Productos',
  STOCK: 'Stock',
} as const;

export type Modulo = keyof typeof MODULOS;

type DatosAccion = { modulo: Modulo; nombre: string };

// Acciones que quedan en el registro de actividad (HU-01-31). Para sumar una (por
// ejemplo, una venta) agregala acá y guardala con registrarActividad():
// no hace falta migrar. No cambies el código de una que ya se usó.
export const ACCIONES = {
  'usuario.crear': { modulo: 'USUARIOS', nombre: 'Creó un usuario' },
  'usuario.editar': {
    modulo: 'USUARIOS',
    nombre: 'Editó los datos de un usuario',
  },
  'usuario.cambiar_password': {
    modulo: 'USUARIOS',
    nombre: 'Cambió la contraseña de un usuario',
  },
  'usuario.cambiar_rol': {
    modulo: 'USUARIOS',
    nombre: 'Cambió el rol de un usuario',
  },
  'usuario.cambiar_sucursales': {
    modulo: 'USUARIOS',
    nombre: 'Cambió las sucursales de un usuario',
  },
  'usuario.desactivar': { modulo: 'USUARIOS', nombre: 'Desactivó un usuario' },
  'usuario.reactivar': { modulo: 'USUARIOS', nombre: 'Reactivó un usuario' },
  'invitacion.enviar': { modulo: 'USUARIOS', nombre: 'Envió una invitación' },
  'invitacion.reenviar': {
    modulo: 'USUARIOS',
    nombre: 'Reenvió una invitación',
  },
  'invitacion.revocar': { modulo: 'USUARIOS', nombre: 'Revocó una invitación' },
  'invitacion.aceptar': { modulo: 'USUARIOS', nombre: 'Aceptó una invitación' },
  'rol.crear': { modulo: 'ROLES', nombre: 'Creó un rol' },
  'rol.editar': { modulo: 'ROLES', nombre: 'Editó un rol' },
  'rol.eliminar': { modulo: 'ROLES', nombre: 'Eliminó un rol' },
  'empresa.crear': { modulo: 'EMPRESA', nombre: 'Creó la empresa' },
  'empresa.editar': {
    modulo: 'EMPRESA',
    nombre: 'Editó los datos de la empresa',
  },
  'empresa.cambiar_preferencias': {
    modulo: 'EMPRESA',
    nombre: 'Cambió las preferencias de la empresa',
  },
  'empresa.cambiar_logo': { modulo: 'EMPRESA', nombre: 'Cambió el logo' },
  'empresa.quitar_logo': { modulo: 'EMPRESA', nombre: 'Quitó el logo' },
  'empresa.transferir_titularidad': {
    modulo: 'EMPRESA',
    nombre: 'Transfirió la titularidad',
  },
  'empresa.dar_de_baja': {
    modulo: 'EMPRESA',
    nombre: 'Dio de baja la empresa',
  },
  'empresa.revertir_baja': {
    modulo: 'EMPRESA',
    nombre: 'Revirtió la baja de la empresa',
  },
  'plan.cambiar': { modulo: 'EMPRESA', nombre: 'Cambió el plan' },
  'sucursal.crear': { modulo: 'SUCURSALES', nombre: 'Creó una sucursal' },
  'sucursal.editar': { modulo: 'SUCURSALES', nombre: 'Editó una sucursal' },
  'sucursal.desactivar': {
    modulo: 'SUCURSALES',
    nombre: 'Desactivó una sucursal',
  },
  'sucursal.reactivar': {
    modulo: 'SUCURSALES',
    nombre: 'Reactivó una sucursal',
  },
  'sucursal.hacer_principal': {
    modulo: 'SUCURSALES',
    nombre: 'Cambió la sucursal principal',
  },
  'producto.crear': { modulo: 'PRODUCTOS', nombre: 'Creó un producto' },
  'producto.editar': { modulo: 'PRODUCTOS', nombre: 'Editó un producto' },
  'producto.importar': {
    modulo: 'PRODUCTOS',
    nombre: 'Importó productos desde un archivo',
  },
  'producto.actualizar_precios': {
    modulo: 'PRODUCTOS',
    nombre: 'Actualizó los precios de varios productos',
  },
  'producto.desactivar': {
    modulo: 'PRODUCTOS',
    nombre: 'Desactivó un producto',
  },
  'producto.reactivar': {
    modulo: 'PRODUCTOS',
    nombre: 'Reactivó un producto',
  },
  'producto.cambiar_imagen': {
    modulo: 'PRODUCTOS',
    nombre: 'Cambió la imagen de un producto',
  },
  'producto.quitar_imagen': {
    modulo: 'PRODUCTOS',
    nombre: 'Quitó la imagen de un producto',
  },
  'categoria.crear': { modulo: 'PRODUCTOS', nombre: 'Creó una categoría' },
  'categoria.editar': { modulo: 'PRODUCTOS', nombre: 'Editó una categoría' },
  'categoria.eliminar': {
    modulo: 'PRODUCTOS',
    nombre: 'Eliminó una categoría',
  },
  'categoria.mover_productos': {
    modulo: 'PRODUCTOS',
    nombre: 'Pasó los productos de una categoría a otra',
  },
  'marca.crear': { modulo: 'PRODUCTOS', nombre: 'Creó una marca' },
  'marca.editar': { modulo: 'PRODUCTOS', nombre: 'Editó una marca' },
  'marca.eliminar': { modulo: 'PRODUCTOS', nombre: 'Eliminó una marca' },
  'stock.definir_limites': {
    modulo: 'STOCK',
    nombre: 'Definió el stock mínimo y máximo',
  },
  'stock.definir_ubicacion': {
    modulo: 'STOCK',
    nombre: 'Cambió la ubicación de un producto',
  },
  'stock.cargar_inicial': {
    modulo: 'STOCK',
    nombre: 'Cargó el stock inicial',
  },
  'stock.ajustar': { modulo: 'STOCK', nombre: 'Ajustó el stock' },
  'stock.identificar_lotes': {
    modulo: 'STOCK',
    nombre: 'Indicó de qué lotes es el stock de un producto',
  },
  'stock.registrar_merma': { modulo: 'STOCK', nombre: 'Registró una merma' },
  'stock.anular_movimiento': {
    modulo: 'STOCK',
    nombre: 'Anuló un ajuste o una merma',
  },
  'transferencia.enviar': {
    modulo: 'STOCK',
    nombre: 'Envió una transferencia',
  },
  'transferencia.cambiar_fecha': {
    modulo: 'STOCK',
    nombre: 'Cambió la fecha estimada de una transferencia',
  },
  'transferencia.recibir': {
    modulo: 'STOCK',
    nombre: 'Recibió una transferencia',
  },
  'transferencia.cancelar': {
    modulo: 'STOCK',
    nombre: 'Canceló una transferencia',
  },
  'reserva.crear': { modulo: 'STOCK', nombre: 'Reservó stock' },
  'reserva.cancelar': { modulo: 'STOCK', nombre: 'Canceló una reserva' },
  'recuento.iniciar': { modulo: 'STOCK', nombre: 'Inició un recuento' },
  'recuento.finalizar': { modulo: 'STOCK', nombre: 'Finalizó un recuento' },
  'recuento.cancelar': { modulo: 'STOCK', nombre: 'Canceló un recuento' },
  'recuento.recontar': {
    modulo: 'STOCK',
    nombre: 'Pidió volver a contar productos',
  },
  'recuento.aprobar': { modulo: 'STOCK', nombre: 'Aprobó un recuento' },
  'recuento.descartar': { modulo: 'STOCK', nombre: 'Descartó un recuento' },
} as const satisfies Record<string, DatosAccion>;

export type Accion = keyof typeof ACCIONES;

export const accionesDe = (modulo: Modulo) =>
  (Object.keys(ACCIONES) as Accion[]).filter(
    (accion) => ACCIONES[accion].modulo === modulo,
  );

// Los únicos datos que se guardan en el registro, con el nombre que se muestra.
// Lo que no está acá se descarta: nunca agregues contraseñas, tokens ni secretos.
export const CAMPOS = {
  nombre: 'Nombre',
  apellido: 'Apellido',
  descripcion: 'Descripción',
  razonSocial: 'Razón social',
  cuit: 'CUIT',
  condicionIva: 'Condición frente al IVA',
  email: 'Correo',
  telefono: 'Teléfono',
  direccion: 'Dirección',
  rol: 'Rol',
  sucursales: 'Sucursales',
  origen: 'Sucursal de origen',
  destino: 'Sucursal de destino',
  permisos: 'Permisos',
  activo: 'Activo',
  activa: 'Activa',
  principal: 'Sucursal principal',
  moneda: 'Moneda',
  zonaHoraria: 'Zona horaria',
  stockNegativo: 'Si no hay stock suficiente',
  diasAvisoVencimiento: 'Días de aviso antes de un vencimiento',
  sku: 'SKU',
  codigoBarras: 'Códigos de barras',
  presentaciones: 'Presentaciones',
  unidadMedida: 'Unidad de medida',
  controlaVencimiento: 'Controla el vencimiento',
  categoria: 'Categoría',
  categoriaPadre: 'Categoría principal',
  productosMovidos: 'Productos que cambiaron de categoría',
  marca: 'Marca',
  // El costo no va: el registro lo puede leer quien no tiene permiso para verlo.
  precioVenta: 'Precio de venta',
  preciosActualizados: 'Qué se actualizó',
  aumento: 'Aumento',
  descuento: 'Baja',
  alicuotaIva: 'Alícuota de IVA',
  variantes: 'Variantes',
  movimientoAnulado: 'Movimiento anulado',
  stock: 'Stock',
  lotes: 'Lotes',
  cantidadReservada: 'Cantidad reservada',
  referencia: 'Cliente o referencia',
  reservadoHasta: 'Reservado hasta',
  stockMinimo: 'Stock mínimo',
  stockMaximo: 'Stock máximo',
  ubicacion: 'Ubicación',
  motivo: 'Motivo',
  observacion: 'Observación',
  fechaEstimada: 'Llegada estimada',
  productos: 'Productos',
  diferencias: 'Diferencias',
  productosAContar: 'Productos a contar',
  productosContados: 'Productos contados',
  productosSinContar: 'Productos sin contar',
  productosARecontar: 'Productos a volver a contar',
  productosAjustados: 'Productos ajustados',
  archivo: 'Archivo',
  productosCreados: 'Productos creados',
  productosActualizados: 'Productos actualizados',
  productosConStock: 'Productos con stock inicial',
  titular: 'Dueño',
  plan: 'Plan',
  cuentasDesactivadas: 'Cuentas desactivadas',
  cuentasReactivadas: 'Cuentas reactivadas',
  sucursalesSoloConsulta: 'Sucursales que pasaron a solo consulta',
  sucursalesRecuperadas: 'Sucursales que volvieron a operar',
} as const;

export type Campo = keyof typeof CAMPOS;
