import { Controller, Get } from '@nestjs/common';
import { EmpresaActual } from '../auth/empresa-actual.decorator.js';
import { RequierePermiso } from './requiere-permiso.decorator.js';
import { RolesService } from './roles.service.js';

@Controller('roles')
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @RequierePermiso('usuarios.ver')
  @Get()
  listar(@EmpresaActual() negocioId: string) {
    return this.roles.listar(negocioId);
  }
}
