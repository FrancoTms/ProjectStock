import { Body, Controller, Get, Put } from '@nestjs/common';
import { Publica } from '../auth/publica.decorator.js';
import { SesionActual } from '../auth/sesion-actual.decorator.js';
import type { SesionActiva } from '../auth/sesiones.service.js';
import { SinEmpresa } from '../auth/sin-empresa.decorator.js';
import { ElegirPlanDto } from './dto/elegir-plan.dto.js';
import { PlanesService } from './planes.service.js';

@SinEmpresa()
@Controller('planes')
export class PlanesController {
  constructor(private readonly planes: PlanesService) {}

  // Pública: la comparación se ve antes de registrarse.
  @Publica()
  @Get()
  listar() {
    return this.planes.listar();
  }

  @Get('elegido')
  elegido(@SesionActual() sesion: SesionActiva) {
    return this.planes.elegido(sesion.usuario.id);
  }

  @Put('elegido')
  elegir(
    @SesionActual() sesion: SesionActiva,
    @Body() { plan }: ElegirPlanDto,
  ) {
    return this.planes.elegir(sesion.usuario.id, plan);
  }
}
