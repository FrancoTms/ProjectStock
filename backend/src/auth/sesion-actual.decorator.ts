import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { SesionActiva } from './sesiones.service.js';

export type RequestConSesion = Request & { sesion: SesionActiva };

export const SesionActual = createParamDecorator(
  (_data: unknown, context: ExecutionContext) =>
    context.switchToHttp().getRequest<RequestConSesion>().sesion,
);
