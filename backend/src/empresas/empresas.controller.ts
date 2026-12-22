import { Body, Controller, Get, Post } from '@nestjs/common';
import { SesionActual } from '../auth/sesion-actual.decorator.js';
import type { SesionActiva } from '../auth/sesiones.service.js';
import { CrearEmpresaDto } from './dto/crear-empresa.dto.js';
import { EmpresasService } from './empresas.service.js';

@Controller('empresas')
export class EmpresasController {
  constructor(private readonly empresas: EmpresasService) {}

  @Post()
  crear(@SesionActual() sesion: SesionActiva, @Body() dto: CrearEmpresaDto) {
    return this.empresas.crear(sesion.usuario.id, dto);
  }

  // La empresa sale de la sesión: nunca se pide por id.
  @Get('actual')
  actual(@SesionActual() sesion: SesionActiva) {
    return this.empresas.actual(sesion.usuario.negocioId);
  }
}
