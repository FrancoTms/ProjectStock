import type { Funcion } from '../planes/funciones.js';

// Catálogo global de permisos: lo define el código y se sincroniza con la tabla
// permisos al arrancar. Para sumar uno, agregalo acá y usalo con @RequierePermiso().
// requiere: los que hacen falta para que sirva (HU-02-46). Van todos, también los que
// piden esos.
export const PERMISOS = [
  // Administración
  {
    codigo: 'empresa.editar',
    modulo: 'Administración',
    descripcion: 'Editar los datos y preferencias de la empresa',
  },
  {
    codigo: 'sucursales.gestionar',
    modulo: 'Administración',
    descripcion: 'Crear, editar y desactivar sucursales',
  },
  {
    codigo: 'usuarios.ver',
    modulo: 'Administración',
    descripcion: 'Ver los usuarios y los roles',
  },
  {
    codigo: 'usuarios.gestionar',
    modulo: 'Administración',
    descripcion: 'Crear, editar y desactivar usuarios y cambiar su rol',
  },
  {
    codigo: 'roles.gestionar',
    modulo: 'Administración',
    descripcion: 'Elegir los permisos de cada rol',
  },
  {
    codigo: 'plan.gestionar',
    modulo: 'Administración',
    descripcion: 'Ver el plan con sus precios y pedir cambios',
  },
  {
    codigo: 'auditoria.ver',
    modulo: 'Administración',
    descripcion: 'Consultar el registro de actividad',
  },
  // Stock
  {
    codigo: 'productos.ver',
    modulo: 'Stock',
    descripcion: 'Consultar productos',
  },
  {
    codigo: 'productos.editar',
    modulo: 'Stock',
    descripcion: 'Crear y editar productos',
    requiere: ['productos.ver'],
  },
  {
    codigo: 'productos.desactivar',
    modulo: 'Stock',
    descripcion: 'Desactivar y reactivar productos',
    requiere: ['productos.ver'],
  },
  {
    codigo: 'categorias.gestionar',
    modulo: 'Stock',
    descripcion: 'Crear, editar y eliminar categorías',
    requiere: ['productos.ver'],
  },
  {
    codigo: 'costos.ver',
    modulo: 'Stock',
    descripcion: 'Ver y cargar los costos y los márgenes',
    requiere: ['productos.ver'],
  },
  {
    codigo: 'precios.editar',
    modulo: 'Stock',
    descripcion: 'Cambiar precios',
    requiere: ['productos.ver', 'productos.editar'],
  },
  { codigo: 'stock.ver', modulo: 'Stock', descripcion: 'Consultar el stock' },
  {
    codigo: 'stock.ajustar',
    modulo: 'Stock',
    descripcion:
      'Ajustar el stock, registrar mermas, anularlos y definir su mínimo, máximo y ubicación',
    requiere: ['stock.ver'],
  },
  {
    codigo: 'stock.transferir',
    modulo: 'Stock',
    descripcion: 'Transferir stock entre sucursales',
    requiere: ['stock.ver'],
  },
  {
    codigo: 'stock.reservar',
    modulo: 'Stock',
    descripcion: 'Reservar stock para un cliente y cancelar reservas',
    requiere: ['stock.ver'],
  },
  {
    codigo: 'recuentos.hacer',
    modulo: 'Stock',
    descripcion: 'Hacer recuentos',
  },
  {
    codigo: 'recuentos.aprobar',
    modulo: 'Stock',
    descripcion: 'Aprobar recuentos',
    requiere: ['recuentos.hacer', 'stock.ver'],
  },
  {
    codigo: 'stock.reportes',
    modulo: 'Stock',
    descripcion: 'Ver los reportes de inventario',
  },
  // Compra y venta
  {
    codigo: 'ventas.registrar',
    modulo: 'Compra y venta',
    descripcion: 'Registrar ventas y cobros',
  },
  {
    codigo: 'ventas.anular',
    modulo: 'Compra y venta',
    descripcion: 'Anular ventas',
  },
  {
    codigo: 'compras.registrar',
    modulo: 'Compra y venta',
    descripcion: 'Registrar compras y gestionar proveedores',
  },
  {
    codigo: 'caja.operar',
    modulo: 'Compra y venta',
    descripcion: 'Abrir y cerrar la caja',
  },
  {
    codigo: 'gastos.registrar',
    modulo: 'Compra y venta',
    descripcion: 'Registrar gastos',
  },
  {
    codigo: 'ventas.reportes',
    modulo: 'Compra y venta',
    descripcion: 'Ver ganancias y reportes de ventas',
  },
  // Clientes
  {
    codigo: 'clientes.ver',
    modulo: 'Clientes',
    descripcion: 'Consultar clientes',
  },
  {
    codigo: 'clientes.editar',
    modulo: 'Clientes',
    descripcion: 'Crear y editar clientes',
  },
  {
    codigo: 'cuenta-corriente.gestionar',
    modulo: 'Clientes',
    descripcion: 'Registrar pagos y gestionar cuentas corrientes',
  },
] as const;

export type CodigoPermiso = (typeof PERMISOS)[number]['codigo'];

export const TODOS_LOS_PERMISOS: CodigoPermiso[] = PERMISOS.map(
  (p) => p.codigo,
);

const requisitos = new Map<CodigoPermiso, readonly CodigoPermiso[]>(
  PERMISOS.map((p) => [p.codigo, 'requiere' in p ? p.requiere : []]),
);

// El primero al que le falta otro para servir. undefined = están todos.
export function permisoIncompleto(permisos: CodigoPermiso[]) {
  for (const codigo of permisos) {
    const falta = requisitos.get(codigo)?.find((r) => !permisos.includes(r));
    if (falta) return { codigo, falta };
  }
}

export type ClaveRol = 'DUENO' | 'ADMINISTRADOR' | 'ENCARGADO' | 'EMPLEADO';

// Solo del Dueño, salvo que se los dé a otro rol.
const DEL_DUENO: CodigoPermiso[] = ['plan.gestionar', 'auditoria.ver'];

type RolDeSistema = {
  clave: ClaveRol;
  nombre: string;
  descripcion: string;
  esAdministrador: boolean;
  // Función del plan que hace falta para asignar el rol.
  funcion?: Funcion;
  // Permisos con que se crea. El Dueño no los necesita: tiene todos siempre.
  permisos: CodigoPermiso[];
};

// Se crean en cada empresa. Qué rol se puede asignar depende del plan: en Básico
// solo hay Dueño; en Intermedio, Dueño y Empleado (el cupo de administradores es
// el del Dueño); en Completo, todos.
export const ROLES_DE_SISTEMA: RolDeSistema[] = [
  {
    clave: 'DUENO',
    nombre: 'Dueño',
    descripcion: 'Creó la empresa y tiene todos los permisos',
    esAdministrador: true,
    permisos: [],
  },
  {
    clave: 'ADMINISTRADOR',
    nombre: 'Administrador',
    descripcion: 'Administra la empresa, salvo el plan',
    esAdministrador: true,
    permisos: TODOS_LOS_PERMISOS.filter((p) => !DEL_DUENO.includes(p)),
  },
  {
    clave: 'ENCARGADO',
    nombre: 'Encargado',
    descripcion: 'Opera stock, ventas y clientes de sus sucursales',
    esAdministrador: false,
    funcion: 'ROL_ENCARGADO',
    permisos: [
      'usuarios.ver',
      'productos.ver',
      'productos.editar',
      'costos.ver',
      'precios.editar',
      'stock.ver',
      'stock.ajustar',
      'stock.transferir',
      'stock.reservar',
      'recuentos.hacer',
      'recuentos.aprobar',
      'stock.reportes',
      'ventas.registrar',
      'ventas.anular',
      'compras.registrar',
      'caja.operar',
      'gastos.registrar',
      'clientes.ver',
      'clientes.editar',
      'cuenta-corriente.gestionar',
    ],
  },
  {
    clave: 'EMPLEADO',
    nombre: 'Empleado',
    // Por defecto solo consulta (HU-02-46); el administrador le suma permisos.
    descripcion: 'Consulta productos y stock',
    esAdministrador: false,
    permisos: ['productos.ver', 'stock.ver'],
  },
];
