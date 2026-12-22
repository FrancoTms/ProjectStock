import { applyDecorators, SetMetadata, UseGuards } from '@nestjs/common';
import type { Funcion } from './funciones.js';
import { FUNCION_REQUERIDA, PlanGuard } from './plan.guard.js';

// Rechaza la ruta (o todo el controlador) si el plan de la empresa no incluye la
// función. El módulo que lo use tiene que importar PlanesModule.
export const RequiereFuncion = (funcion: Funcion) =>
  applyDecorators(
    SetMetadata(FUNCION_REQUERIDA, funcion),
    UseGuards(PlanGuard),
  );
