import { Body, Controller, Get, HttpCode, Patch } from '@nestjs/common';
import { SesionActual } from '../auth/sesion-actual.decorator.js';
import type { SesionActiva } from '../auth/sesiones.service.js';
import { SinCambioPassword } from '../auth/sin-cambio-password.decorator.js';
import { SinEmpresa } from '../auth/sin-empresa.decorator.js';
import { ActualizarPerfilDto } from './dto/actualizar-perfil.dto.js';
import { CambiarPasswordDto } from './dto/cambiar-password.dto.js';
import { PerfilService } from './perfil.service.js';

// El usuario sale siempre de la sesión, nunca de un parámetro: cada uno solo
// puede ver y editar su propia cuenta.
@SinEmpresa()
@Controller('perfil')
export class PerfilController {
  constructor(private readonly perfil: PerfilService) {}

  @SinCambioPassword()
  @Get()
  obtener(@SesionActual() sesion: SesionActiva) {
    return this.perfil.obtener(sesion.usuario.id);
  }

  @Patch()
  actualizar(
    @SesionActual() sesion: SesionActiva,
    @Body() dto: ActualizarPerfilDto,
  ) {
    return this.perfil.actualizar(sesion.usuario.id, dto);
  }

  // También es el cambio obligatorio de la contraseña inicial (HU-01-13).
  @SinCambioPassword()
  @Patch('password')
  @HttpCode(204)
  cambiarPassword(
    @SesionActual() sesion: SesionActiva,
    @Body() dto: CambiarPasswordDto,
  ) {
    return this.perfil.cambiarPassword(sesion.usuario.id, sesion.id, dto);
  }
}
