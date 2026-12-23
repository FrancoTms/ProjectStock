import {
  Body,
  Controller,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { EmpresaActual } from '../auth/empresa-actual.decorator.js';
import { SesionActual } from '../auth/sesion-actual.decorator.js';
import type { SesionActiva } from '../auth/sesiones.service.js';
import { RequierePermiso } from '../permisos/requiere-permiso.decorator.js';
import { RequiereFuncion } from '../planes/requiere-funcion.decorator.js';
import { CrearInvitacionDto } from './dto/crear-invitacion.dto.js';
import { InvitacionesService } from './invitaciones.service.js';

@RequierePermiso('usuarios.gestionar')
@RequiereFuncion('INVITACIONES')
@Controller('invitaciones')
export class InvitacionesController {
  constructor(private readonly invitaciones: InvitacionesService) {}

  @Post()
  crear(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Body() dto: CrearInvitacionDto,
  ) {
    return this.invitaciones.crear(negocioId, sesion.usuario.id, dto);
  }

  @Post(':id/reenvio')
  @HttpCode(200)
  reenviar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    // Un id que no es UUID responde igual que uno que no existe.
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
  ) {
    return this.invitaciones.reenviar(negocioId, sesion.usuario.id, id);
  }
}
