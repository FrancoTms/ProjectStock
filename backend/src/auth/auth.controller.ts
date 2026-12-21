import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { LoginDto } from './dto/login.dto.js';
import { RegistroDto } from './dto/registro.dto.js';
import { Publica } from './publica.decorator.js';
import { SesionActual } from './sesion-actual.decorator.js';
import { type SesionActiva, SesionesService } from './sesiones.service.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sesiones: SesionesService,
  ) {}

  @Publica()
  @Post('registro')
  registrar(@Body() dto: RegistroDto) {
    return this.auth.registrar(dto);
  }

  @Publica()
  @Post('login')
  @HttpCode(200)
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto);
  }

  @Get('me')
  yo(@SesionActual() sesion: SesionActiva) {
    return sesion.usuario;
  }

  @Post('logout')
  @HttpCode(204)
  logout(@SesionActual() sesion: SesionActiva) {
    return this.sesiones.cerrar(sesion.id);
  }
}
