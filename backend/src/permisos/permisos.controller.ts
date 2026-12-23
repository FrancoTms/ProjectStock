import { Controller, Get } from '@nestjs/common';
import { SesionActual } from '../auth/sesion-actual.decorator.js';
import type { SesionActiva } from '../auth/sesiones.service.js';
import { SinEmpresa } from '../auth/sin-empresa.decorator.js';
import { PermisosService } from './permisos.service.js';
import { RequierePermiso } from './requiere-permiso.decorator.js';

@Controller('permisos')
export class PermisosController {
  constructor(private readonly permisos: PermisosService) {}

  // Para que el front muestre solo lo que el usuario puede usar.
  @SinEmpresa()
  @Get('mios')
  mios(@SesionActual() sesion: SesionActiva) {
    return this.permisos.mios(sesion.usuario.id, sesion.usuario.negocioId);
  }

  @RequierePermiso('usuarios.ver')
  @Get()
  catalogo() {
    return this.permisos.catalogo();
  }
}
