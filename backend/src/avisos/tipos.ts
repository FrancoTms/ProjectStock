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
  // Llega siempre por todos los canales: no se puede desactivar.
  obligatorio: boolean;
};

// Tipos de aviso del sistema (HU-01-29). Para sumar uno (por ejemplo, stock
// crítico) agregalo acá y emitilo con publicarAviso(): no hace falta migrar.
export const TIPOS_DE_AVISO = {
  INVITACION_ACEPTADA: {
    nombre: 'Invitaciones aceptadas',
    descripcion: 'Cuando una persona que invitaron se suma a la empresa.',
    permiso: 'usuarios.gestionar',
    ruta: '/usuarios',
    obligatorio: false,
  },
  PLAN_CAMBIADO: {
    nombre: 'Cambios de plan',
    descripcion: 'Cuando cambia el plan de la empresa.',
    permiso: 'plan.gestionar',
    ruta: '/plan',
    obligatorio: false,
  },
  SEGURIDAD_CUENTA: {
    nombre: 'Seguridad de tu cuenta',
    descripcion:
      'Cuando cambia tu contraseña o se activa o desactiva la verificación en dos pasos.',
    permiso: null,
    ruta: '/perfil',
    obligatorio: true,
  },
} as const satisfies Record<string, DatosTipo>;

export type TipoAviso = keyof typeof TIPOS_DE_AVISO;

// Lo que rige hasta que el usuario elige otra cosa.
export const CANALES_INICIALES = { sistema: true, correo: false };

// Los tipos que puede ver quien tiene esos permisos.
export const tiposPara = (permisos: CodigoPermiso[]) =>
  (Object.keys(TIPOS_DE_AVISO) as TipoAviso[]).filter((tipo) => {
    const { permiso } = TIPOS_DE_AVISO[tipo];
    return permiso === null || permisos.includes(permiso);
  });
