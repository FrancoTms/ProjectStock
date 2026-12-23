import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ES_PUBLICA } from './publica.decorator.js';
import type { RequestConSesion } from './sesion-actual.decorator.js';
import { PERMITE_SIN_EMPRESA } from './sin-empresa.decorator.js';

export const sinEmpresa = () =>
  new ForbiddenException({
    statusCode: 403,
    error: 'Forbidden',
    codigo: 'SIN_EMPRESA',
    message: 'Primero tenés que crear tu empresa',
  });

@Injectable()
export class EmpresaGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext) {
    const destino = [context.getHandler(), context.getClass()];
    if (
      this.reflector.getAllAndOverride<boolean>(ES_PUBLICA, destino) ||
      this.reflector.getAllAndOverride<boolean>(PERMITE_SIN_EMPRESA, destino)
    ) {
      return true;
    }
    const { sesion } = context.switchToHttp().getRequest<RequestConSesion>();
    if (!sesion.usuario.negocioId) throw sinEmpresa();
    return true;
  }
}
