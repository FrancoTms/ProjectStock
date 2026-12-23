import {
  applyDecorators,
  createParamDecorator,
  ExecutionContext,
  UseGuards,
} from '@nestjs/common';
import { Publica } from '../auth/publica.decorator.js';
import { PlataformaGuard, type RequestPlataforma } from './plataforma.guard.js';

// Rutas del panel de StockAI. Quedan fuera de los controles de las empresas
// (sesión, empresa, rol y plan) y exigen una sesión del panel.
export const Plataforma = () =>
  applyDecorators(Publica(), UseGuards(PlataformaGuard));

export const SesionPlataformaActual = createParamDecorator(
  (_data: unknown, context: ExecutionContext) =>
    context.switchToHttp().getRequest<RequestPlataforma>().sesionPlataforma,
);
