import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
} from '@nestjs/common';
import { EmpresaActual } from '../auth/empresa-actual.decorator.js';
import { SesionActual } from '../auth/sesion-actual.decorator.js';
import type { SesionActiva } from '../auth/sesiones.service.js';
import { RequierePermiso } from '../permisos/requiere-permiso.decorator.js';
import { AsignarRolDto } from './dto/asignar-rol.dto.js';
import { UsuariosService } from './usuarios.service.js';

@Controller('usuarios')
export class UsuariosController {
  constructor(private readonly usuarios: UsuariosService) {}

  @RequierePermiso('usuarios.ver')
  @Get()
  listar(@EmpresaActual() negocioId: string) {
    return this.usuarios.listar(negocioId);
  }

  @RequierePermiso('usuarios.gestionar')
  @Patch(':id/rol')
  asignarRol(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @Body() { rolId }: AsignarRolDto,
  ) {
    return this.usuarios.asignarRol(negocioId, sesion.usuario.id, id, rolId);
  }
}
