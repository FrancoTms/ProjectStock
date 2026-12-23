import { Body, Controller, Headers, HttpCode, Post } from '@nestjs/common';
import { Publica } from '../auth/publica.decorator.js';
import { SesionActual } from '../auth/sesion-actual.decorator.js';
import type { SesionActiva } from '../auth/sesiones.service.js';
import { SinEmpresa } from '../auth/sin-empresa.decorator.js';
import { AceptacionService } from './aceptacion.service.js';
import {
  AceptarConCuentaNuevaDto,
  EnlaceInvitacionDto,
} from './dto/aceptar-invitacion.dto.js';

// Lo que usa la persona invitada (HU-01-11). El token va siempre en el body, así
// no queda en los logs.
@SinEmpresa()
@Controller('invitaciones')
export class AceptacionController {
  constructor(private readonly aceptacion: AceptacionService) {}

  @Publica()
  @Post('consulta')
  @HttpCode(200)
  consultar(@Body() { token }: EnlaceInvitacionDto) {
    return this.aceptacion.consultar(token);
  }

  @Publica()
  @Post('aceptacion/cuenta-nueva')
  aceptarConCuentaNueva(
    @Body() dto: AceptarConCuentaNuevaDto,
    @Headers('user-agent') userAgent?: string,
  ) {
    return this.aceptacion.aceptarConCuentaNueva(dto, userAgent);
  }

  // Con la cuenta que ya tiene: hay que haber iniciado sesión con ella.
  @Post('aceptacion')
  @HttpCode(204)
  aceptar(
    @SesionActual() { usuario }: SesionActiva,
    @Body() { token }: EnlaceInvitacionDto,
  ) {
    return this.aceptacion.aceptar(usuario, token);
  }
}
