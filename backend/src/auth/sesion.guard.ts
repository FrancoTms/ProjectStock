import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ES_PUBLICA } from './publica.decorator.js';
import { NO_RENUEVA_SESION } from './no-renueva-sesion.decorator.js';
import type { RequestConSesion } from './sesion-actual.decorator.js';
import { SesionesService } from './sesiones.service.js';

@Injectable()
export class SesionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sesiones: SesionesService,
  ) {}

  async canActivate(context: ExecutionContext) {
    const destino = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(ES_PUBLICA, destino)) {
      return true;
    }
    const renovar = !this.reflector.getAllAndOverride<boolean>(
      NO_RENUEVA_SESION,
      destino,
    );

    const request = context.switchToHttp().getRequest<RequestConSesion>();
    const [tipo, token] = request.headers.authorization?.split(' ') ?? [];
    const sesion =
      tipo === 'Bearer' && token
        ? await this.sesiones.validar(token, { renovar })
        : null;

    if (!sesion) {
      throw new UnauthorizedException('Tu sesión no es válida o expiró');
    }
    request.sesion = sesion;
    return true;
  }
}
