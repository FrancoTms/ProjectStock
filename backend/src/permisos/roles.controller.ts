import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { EmpresaActual } from '../auth/empresa-actual.decorator.js';
import { SesionActual } from '../auth/sesion-actual.decorator.js';
import type { SesionActiva } from '../auth/sesiones.service.js';
import { RequiereFuncion } from '../planes/requiere-funcion.decorator.js';
import { CrearRolDto, EditarRolDto } from './dto/rol.dto.js';
import { RequierePermiso } from './requiere-permiso.decorator.js';
import { RolesService } from './roles.service.js';

// Un id que no es UUID responde igual que uno que no existe.
const idRol = new ParseUUIDPipe({ errorHttpStatusCode: 404 });

@Controller('roles')
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @RequierePermiso('usuarios.ver')
  @Get()
  listar(@EmpresaActual() negocioId: string) {
    return this.roles.listar(negocioId);
  }

  // Roles personalizados (HU-01-17).
  @RequierePermiso('roles.gestionar')
  @RequiereFuncion('ROLES_PERSONALIZADOS')
  @Post()
  crear(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Body() dto: CrearRolDto,
  ) {
    return this.roles.crear(negocioId, sesion.usuario.id, dto);
  }

  // La función del plan depende del rol: la controla el servicio.
  @RequierePermiso('roles.gestionar')
  @Patch(':id')
  editar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id', idRol) id: string,
    @Body() dto: EditarRolDto,
  ) {
    return this.roles.editar(negocioId, sesion.usuario.id, id, dto);
  }

  @RequierePermiso('roles.gestionar')
  @RequiereFuncion('ROLES_PERSONALIZADOS')
  @Delete(':id')
  @HttpCode(204)
  async eliminar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id', idRol) id: string,
  ) {
    await this.roles.eliminar(negocioId, sesion.usuario.id, id);
  }
}
