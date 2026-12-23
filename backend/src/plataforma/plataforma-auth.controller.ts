import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { Publica } from '../auth/publica.decorator.js';
import { LoginDto } from '../auth/dto/login.dto.js';
import { PlataformaAuthService } from './plataforma-auth.service.js';
import { Plataforma, SesionPlataformaActual } from './plataforma.decorator.js';
import {
  type SesionPlataformaActiva,
  SesionesPlataformaService,
} from './sesiones-plataforma.service.js';

// Acceso al panel interno de StockAI (HU-01-35).
@Controller('plataforma/auth')
export class PlataformaAuthController {
  constructor(
    private readonly auth: PlataformaAuthService,
    private readonly sesiones: SesionesPlataformaService,
  ) {}

  @Publica()
  @Post('login')
  @HttpCode(200)
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto);
  }

  @Plataforma()
  @Get('me')
  yo(@SesionPlataformaActual() sesion: SesionPlataformaActiva) {
    return sesion.admin;
  }

  @Plataforma()
  @Post('logout')
  @HttpCode(204)
  logout(@SesionPlataformaActual() sesion: SesionPlataformaActiva) {
    return this.sesiones.cerrar(sesion.id);
  }
}
