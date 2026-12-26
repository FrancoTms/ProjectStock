import type { CodigoPermiso } from '../permisos/catalogo.js';

type DatosTipo = {
  // Cómo se muestra en las preferencias (HU-01-30).
  nombre: string;
  descripcion: string;
  // Permiso del módulo: sin él no se recibe ni se ve el aviso. null = es de la
  // cuenta propia y le puede llegar a cualquiera.
  permiso: CodigoPermiso | null;
  // Pantalla del frontend que se abre desde el aviso.
  ruta: string;
  // Por dónde llega hasta que el usuario elige otra cosa.
  canales: { sistema: boolean; correo: boolean };
  // Llega siempre por todos los canales: no se puede desactivar.
  obligatorio: boolean;
};

const SOLO_SISTEMA = { sistema: true, correo: false };
const LOS_DOS = { sistema: true, correo: true };

// Tipos de aviso del sistema (HU-01-29). Para sumar uno agregalo acá y emitilo con
// publicarAviso(): no hace falta migrar.
export const TIPOS_DE_AVISO = {
  STOCK_MINIMO: {
    nombre: 'Stock mínimo',
    descripcion:
      'Cuando un producto llega a su mínimo o se queda sin stock en una de tus sucursales.',
    permiso: 'stock.ver',
    ruta: '/stock/alertas',
    canales: SOLO_SISTEMA,
    obligatorio: false,
  },
  VENCIMIENTO_LOTES: {
    nombre: 'Vencimiento de mercadería',
    descripcion:
      'Cuando un lote está por vencer o vence en una de tus sucursales.',
    permiso: 'stock.ver',
    ruta: '/stock/vencimientos',
    canales: SOLO_SISTEMA,
    obligatorio: false,
  },
  TRANSFERENCIA: {
    nombre: 'Transferencias',
    descripcion:
      'Cuando envían mercadería a una de tus sucursales, la cancelan o reciben la que envió la tuya.',
    permiso: 'stock.transferir',
    ruta: '/stock/transferencias',
    canales: SOLO_SISTEMA,
    obligatorio: false,
  },
  INVITACION_ACEPTADA: {
    nombre: 'Invitaciones aceptadas',
    descripcion: 'Cuando una persona que invitaron se suma a la empresa.',
    permiso: 'usuarios.gestionar',
    ruta: '/usuarios',
    canales: SOLO_SISTEMA,
    obligatorio: false,
  },
  PLAN_CAMBIADO: {
    nombre: 'Cambios de plan',
    descripcion: 'Cuando cambia el plan de la empresa.',
    permiso: 'plan.gestionar',
    ruta: '/plan',
    canales: SOLO_SISTEMA,
    obligatorio: false,
  },
  PLAN_VENCIMIENTO: {
    nombre: 'Vencimiento del plan',
    descripcion: 'Cuando el plan está por vencer, vence o se renueva.',
    permiso: 'plan.gestionar',
    ruta: '/plan',
    canales: LOS_DOS,
    obligatorio: false,
  },
  SEGURIDAD_CUENTA: {
    nombre: 'Seguridad de tu cuenta',
    descripcion:
      'Cuando cambia tu contraseña, se activa o desactiva la verificación en dos pasos o se transfiere la titularidad de la empresa.',
    permiso: null,
    ruta: '/perfil',
    canales: LOS_DOS,
    obligatorio: true,
  },
} as const satisfies Record<string, DatosTipo>;

export type TipoAviso = keyof typeof TIPOS_DE_AVISO;

// Los tipos que puede ver quien tiene esos permisos.
export const tiposPara = (permisos: CodigoPermiso[]) =>
  (Object.keys(TIPOS_DE_AVISO) as TipoAviso[]).filter((tipo) => {
    const { permiso } = TIPOS_DE_AVISO[tipo];
    return permiso === null || permisos.includes(permiso);
  });
