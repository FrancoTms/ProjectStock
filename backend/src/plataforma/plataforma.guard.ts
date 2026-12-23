import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  type SesionPlataformaActiva,
  SesionesPlataformaService,
} from './sesiones-plataforma.service.js';

export type RequestPlataforma = Request & {
  sesionPlataforma: SesionPlataformaActiva;
};

// Exige una sesión del panel de StockAI. Un token de una empresa no sirve.
@Injectable()
export class PlataformaGuard implements CanActivate {
  constructor(private readonly sesiones: SesionesPlataformaService) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<RequestPlataforma>();
    const [tipo, token] = request.headers.authorization?.split(' ') ?? [];
    const sesion =
      tipo === 'Bearer' && token ? await this.sesiones.validar(token) : null;
    if (!sesion) {
      throw new UnauthorizedException('Tu sesión no es válida o expiró');
    }
    request.sesionPlataforma = sesion;
    return true;
  }
}
