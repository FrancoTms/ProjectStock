import { Controller, Get, Query } from '@nestjs/common';
import { EmpresaActual } from '../auth/empresa-actual.decorator.js';
import { SesionActual } from '../auth/sesion-actual.decorator.js';
import type { SesionActiva } from '../auth/sesiones.service.js';
import { BuscadorService } from './buscador.service.js';
import { BuscarDto } from './dto/buscar.dto.js';

// Buscador de la barra superior (HU-01-28). No pide un permiso: el servicio busca solo
// en los módulos que el usuario puede ver.
@Controller('buscador')
export class BuscadorController {
  constructor(private readonly buscador: BuscadorService) {}

  @Get()
  buscar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Query() { buscar }: BuscarDto,
  ) {
    return this.buscador.buscar(negocioId, sesion.usuario.id, buscar);
  }
}
