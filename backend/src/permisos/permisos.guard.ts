import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { RequestConSesion } from '../auth/sesion-actual.decorator.js';
import type { CodigoPermiso } from './catalogo.js';
import { PermisosService } from './permisos.service.js';
import { PERMISOS_REQUERIDOS } from './requiere-permiso.decorator.js';

// Global, después de SesionGuard y EmpresaGuard. Si el controlador y la ruta
// piden permisos, se exigen todos.
@Injectable()
export class PermisosGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly permisos: PermisosService,
  ) {}

  async canActivate(context: ExecutionContext) {
    const requeridos = this.reflector
      .getAll<(CodigoPermiso[] | undefined)[]>(PERMISOS_REQUERIDOS, [
        context.getClass(),
        context.getHandler(),
      ])
      .flatMap((lista) => lista ?? []);
    if (!requeridos.length) return true;

    const { sesion } = context.switchToHttp().getRequest<RequestConSesion>();
    await this.permisos.exigir(sesion.usuario.id, requeridos);
    return true;
  }
}
