import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { sinEmpresa } from './empresa.guard.js';
import type { RequestConSesion } from './sesion-actual.decorator.js';

// El negocioId del usuario. Sale de la sesión: nunca se recibe del cliente.
export const EmpresaActual = createParamDecorator(
  (_data: unknown, context: ExecutionContext): string => {
    const { sesion } = context.switchToHttp().getRequest<RequestConSesion>();
    if (!sesion.usuario.negocioId) throw sinEmpresa();
    return sesion.usuario.negocioId;
  },
);
