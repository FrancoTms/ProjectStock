import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { RequestConSesion } from '../auth/sesion-actual.decorator.js';
import { ControlPlanService } from './control-plan.service.js';
import type { Funcion } from './funciones.js';

export const FUNCION_REQUERIDA = 'funcionRequerida';

@Injectable()
export class PlanGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly control: ControlPlanService,
  ) {}

  async canActivate(context: ExecutionContext) {
    const { sesion } = context.switchToHttp().getRequest<RequestConSesion>();
    // Si están marcados el controlador y la ruta, se exigen las dos funciones.
    const funciones = this.reflector.getAll<(Funcion | undefined)[]>(
      FUNCION_REQUERIDA,
      [context.getClass(), context.getHandler()],
    );
    for (const funcion of funciones) {
      if (funcion) {
        await this.control.exigirFuncion(sesion.usuario.negocioId, funcion);
      }
    }
    return true;
  }
}
