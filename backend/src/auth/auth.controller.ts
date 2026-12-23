import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { LoginDto } from './dto/login.dto.js';
import { RecuperacionDto } from './dto/recuperacion.dto.js';
import { RegistroDto } from './dto/registro.dto.js';
import { RestablecimientoDto } from './dto/restablecimiento.dto.js';
import { VerificacionDto } from './dto/verificacion.dto.js';
import { Publica } from './publica.decorator.js';
import { RecuperacionService } from './recuperacion.service.js';
import { SesionActual } from './sesion-actual.decorator.js';
import { type SesionActiva, SesionesService } from './sesiones.service.js';
import { SinCambioPassword } from './sin-cambio-password.decorator.js';
import { SinEmpresa } from './sin-empresa.decorator.js';
import { VerificacionService } from './verificacion.service.js';

@SinEmpresa()
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sesiones: SesionesService,
    private readonly recuperacion: RecuperacionService,
    private readonly verificacion: VerificacionService,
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

  // Responde igual exista o no la cuenta.
  @Publica()
  @Post('recuperacion')
  @HttpCode(202)
  solicitarRecuperacion(@Body() dto: RecuperacionDto) {
    this.recuperacion.solicitar(dto);
  }

  @Publica()
  @Post('restablecimiento')
  @HttpCode(204)
  restablecer(@Body() dto: RestablecimientoDto) {
    return this.recuperacion.restablecer(dto);
  }

  // Público: el enlace puede abrirse en un dispositivo sin sesión.
  @Publica()
  @Post('verificacion')
  @HttpCode(204)
  verificar(@Body() { token }: VerificacionDto) {
    return this.verificacion.verificar(token);
  }

  @Post('verificacion/reenvio')
  @HttpCode(204)
  reenviarVerificacion(@SesionActual() sesion: SesionActiva) {
    return this.verificacion.reenviar(sesion.usuario.id);
  }

  @SinCambioPassword()
  @Get('me')
  yo(@SesionActual() sesion: SesionActiva) {
    return sesion.usuario;
  }

  @SinCambioPassword()
  @Post('logout')
  @HttpCode(204)
  logout(@SesionActual() sesion: SesionActiva) {
    return this.sesiones.cerrar(sesion.id);
  }
}
