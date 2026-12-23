import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ES_PUBLICA } from './publica.decorator.js';
import type { RequestConSesion } from './sesion-actual.decorator.js';
import { PERMITE_SIN_CAMBIO } from './sin-cambio-password.decorator.js';

// Global, después de SesionGuard: quien tiene la contraseña inicial que le dio
// el administrador no puede hacer nada más hasta definir la suya.
@Injectable()
export class CambioPasswordGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext) {
    const destino = [context.getHandler(), context.getClass()];
    if (
      this.reflector.getAllAndOverride<boolean>(ES_PUBLICA, destino) ||
      this.reflector.getAllAndOverride<boolean>(PERMITE_SIN_CAMBIO, destino)
    ) {
      return true;
    }
    const { sesion } = context.switchToHttp().getRequest<RequestConSesion>();
    if (!sesion.usuario.passwordInicial) return true;
    throw new ForbiddenException({
      statusCode: 403,
      error: 'Forbidden',
      codigo: 'CAMBIO_PASSWORD_REQUERIDO',
      message: 'Antes de seguir tenés que definir tu propia contraseña',
    });
  }
}
