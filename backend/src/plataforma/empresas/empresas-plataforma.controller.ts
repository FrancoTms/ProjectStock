import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { Plataforma, SesionPlataformaActual } from '../plataforma.decorator.js';
import type { SesionPlataformaActiva } from '../sesiones-plataforma.service.js';
import { CambiarPlanDto } from './dto/cambiar-plan.dto.js';
import { ListarEmpresasDto } from './dto/listar-empresas.dto.js';
import { RegistrarPagoDto } from './dto/registrar-pago.dto.js';
import { SuspenderEmpresaDto } from './dto/suspender-empresa.dto.js';
import { EmpresasPlataformaService } from './empresas-plataforma.service.js';

// Empresas clientes vistas desde el panel de StockAI (HU-01-36).
@Plataforma()
@Controller('plataforma/empresas')
export class EmpresasPlataformaController {
  constructor(private readonly empresas: EmpresasPlataformaService) {}

  @Get()
  listar(@Query() filtros: ListarEmpresasDto) {
    return this.empresas.listar(filtros);
  }

  @Get(':id')
  detalle(@Param('id', ParseUUIDPipe) id: string) {
    return this.empresas.detalle(id);
  }

  @Post(':id/suspension')
  suspender(
    @Param('id', ParseUUIDPipe) id: string,
    @SesionPlataformaActual() sesion: SesionPlataformaActiva,
    @Body() { motivo }: SuspenderEmpresaDto,
  ) {
    return this.empresas.suspender(id, sesion.admin.id, motivo);
  }

  @Delete(':id/suspension')
  reactivar(
    @Param('id', ParseUUIDPipe) id: string,
    @SesionPlataformaActual() sesion: SesionPlataformaActiva,
  ) {
    return this.empresas.reactivar(id, sesion.admin.id);
  }

  @Put(':id/plan')
  cambiarPlan(
    @Param('id', ParseUUIDPipe) id: string,
    @SesionPlataformaActual() sesion: SesionPlataformaActiva,
    @Body() { plan }: CambiarPlanDto,
  ) {
    return this.empresas.cambiarPlan(id, sesion.admin.id, plan);
  }

  @Post(':id/pagos')
  registrarPago(
    @Param('id', ParseUUIDPipe) id: string,
    @SesionPlataformaActual() sesion: SesionPlataformaActiva,
    @Body() dto: RegistrarPagoDto,
  ) {
    return this.empresas.registrarPago(id, sesion.admin.id, dto);
  }
}
