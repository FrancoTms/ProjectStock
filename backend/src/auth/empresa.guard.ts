import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PERMITE_EN_CONSULTA } from './en-modo-consulta.decorator.js';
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

// La dio de baja el Dueño (HU-01-33).
export const empresaDeBaja = () =>
  new ForbiddenException({
    statusCode: 403,
    error: 'Forbidden',
    codigo: 'EMPRESA_DE_BAJA',
    message:
      'Tu empresa está dada de baja. Para volver a usarla, comunicate con StockAI.',
  });

// La empresa suspendida (o dada de baja) no opera: solo quedan las rutas que no
// piden empresa, como el perfil o cerrar sesión (HU-01-36).
export const empresaSuspendida = () =>
  new ForbiddenException({
    statusCode: 403,
    error: 'Forbidden',
    codigo: 'EMPRESA_SUSPENDIDA',
    message:
      'Tu empresa está suspendida. Comunicate con StockAI para reactivarla.',
  });

// Terminó la gracia y no se renovó: se consulta, pero no se opera (HU-01-43).
export const planVencido = () =>
  new ForbiddenException({
    statusCode: 403,
    error: 'Forbidden',
    codigo: 'PLAN_VENCIDO',
    message:
      'El plan de tu empresa está vencido: podés consultar la información, pero no hacer cambios. Para renovarlo, comunicate con StockAI.',
  });

const LECTURAS = ['GET', 'HEAD', 'OPTIONS'];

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
    const { sesion, method } = context
      .switchToHttp()
      .getRequest<RequestConSesion>();
    if (!sesion.usuario.negocioId) throw sinEmpresa();
    const { estadoEmpresa, soloConsulta } = sesion.usuario;
    if (estadoEmpresa && estadoEmpresa !== 'ACTIVO') {
      throw estadoEmpresa === 'BAJA' ? empresaDeBaja() : empresaSuspendida();
    }
    if (
      soloConsulta &&
      !LECTURAS.includes(method) &&
      !this.reflector.getAllAndOverride<boolean>(PERMITE_EN_CONSULTA, destino)
    ) {
      throw planVencido();
    }
    return true;
  }
}
