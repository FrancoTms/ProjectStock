import { SetMetadata } from '@nestjs/common';
import type { CodigoPermiso } from './catalogo.js';

export const PERMISOS_REQUERIDOS = 'permisosRequeridos';

// La ruta (o todo el controlador) exige estos permisos del rol del usuario. Si
// además depende del plan, sumale @RequiereFuncion(): hacen falta los dos.
export const RequierePermiso = (...permisos: CodigoPermiso[]) =>
  SetMetadata(PERMISOS_REQUERIDOS, permisos);
