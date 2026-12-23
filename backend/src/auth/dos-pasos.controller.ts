import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { DosPasosService } from './dos-pasos.service.js';
import {
  ConfirmarDosPasosDto,
  DesactivarDosPasosDto,
} from './dto/dos-pasos.dto.js';
import { SesionActual } from './sesion-actual.decorator.js';
import type { SesionActiva } from './sesiones.service.js';
import { SinEmpresa } from './sin-empresa.decorator.js';

// Verificación en dos pasos de la cuenta propia (HU-01-16).
@SinEmpresa()
@Controller('auth/dos-pasos')
export class DosPasosController {
  constructor(private readonly dosPasos: DosPasosService) {}

  @Get()
  estado(@SesionActual() { usuario }: SesionActiva) {
    return this.dosPasos.estado(usuario.id);
  }

  @Post('inicio')
  @HttpCode(200)
  iniciar(@SesionActual() { usuario }: SesionActiva) {
    return this.dosPasos.iniciar(usuario);
  }

  @Post('confirmacion')
  @HttpCode(200)
  confirmar(
    @SesionActual() { usuario }: SesionActiva,
    @Body() { codigo }: ConfirmarDosPasosDto,
  ) {
    return this.dosPasos.confirmar(usuario.id, codigo);
  }

  @Post('desactivacion')
  @HttpCode(204)
  desactivar(
    @SesionActual() { usuario }: SesionActiva,
    @Body() { password }: DesactivarDosPasosDto,
  ) {
    return this.dosPasos.desactivar(usuario.id, password);
  }
}
