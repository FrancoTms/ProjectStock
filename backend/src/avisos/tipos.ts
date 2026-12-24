import type { CodigoPermiso } from '../permisos/catalogo.js';

type DatosTipo = {
  // Permiso del módulo: sin él no se recibe ni se ve el aviso.
  permiso: CodigoPermiso;
  // Pantalla del frontend que se abre desde el aviso.
  ruta: string;
};

// Tipos de aviso del sistema (HU-01-29). Para sumar uno (por ejemplo, stock
// crítico) agregalo acá y emitilo con publicarAviso(): no hace falta migrar.
export const TIPOS_DE_AVISO = {
  INVITACION_ACEPTADA: { permiso: 'usuarios.gestionar', ruta: '/usuarios' },
  PLAN_CAMBIADO: { permiso: 'plan.gestionar', ruta: '/plan' },
} as const satisfies Record<string, DatosTipo>;

export type TipoAviso = keyof typeof TIPOS_DE_AVISO;

// Los tipos que puede ver quien tiene esos permisos.
export const tiposPara = (permisos: CodigoPermiso[]) =>
  (Object.keys(TIPOS_DE_AVISO) as TipoAviso[]).filter((tipo) =>
    permisos.includes(TIPOS_DE_AVISO[tipo].permiso),
  );
