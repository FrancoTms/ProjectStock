import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import { Plataforma, SesionPlataformaActual } from '../plataforma.decorator.js';
import type { SesionPlataformaActiva } from '../sesiones-plataforma.service.js';
import { CambiarOfertaDto } from './dto/cambiar-oferta.dto.js';
import { EditarPlanDto } from './dto/editar-plan.dto.js';
import { PlanesPlataformaService } from './planes-plataforma.service.js';

// Configuración de los planes desde el panel de StockAI (HU-01-45).
@Plataforma()
@Controller('plataforma/planes')
export class PlanesPlataformaController {
  constructor(private readonly planes: PlanesPlataformaService) {}

  @Get()
  listar() {
    return this.planes.listar();
  }

  @Get('historial')
  historial() {
    return this.planes.historial();
  }

  // Qué cambiaría y a cuántas empresas alcanza, antes de confirmar.
  @Post(':codigo/vista-previa')
  @HttpCode(200)
  vistaPrevia(@Param('codigo') codigo: string, @Body() dto: EditarPlanDto) {
    return this.planes.vistaPrevia(codigo, dto);
  }

  @Put(':codigo')
  editar(
    @Param('codigo') codigo: string,
    @SesionPlataformaActual() sesion: SesionPlataformaActiva,
    @Body() dto: EditarPlanDto,
  ) {
    return this.planes.editar(codigo, sesion.admin.id, dto);
  }

  @Put(':codigo/oferta')
  cambiarOferta(
    @Param('codigo') codigo: string,
    @SesionPlataformaActual() sesion: SesionPlataformaActiva,
    @Body() { activo }: CambiarOfertaDto,
  ) {
    return this.planes.cambiarOferta(codigo, sesion.admin.id, activo);
  }

  @Delete(':codigo')
  eliminar(
    @Param('codigo') codigo: string,
    @SesionPlataformaActual() sesion: SesionPlataformaActiva,
  ) {
    return this.planes.eliminar(codigo, sesion.admin.id);
  }
}
