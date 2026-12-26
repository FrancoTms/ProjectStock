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
import { AltaEmpresasService } from './alta-empresas.service.js';
import { AltaEmpresaDto } from './dto/alta-empresa.dto.js';
import { CambiarPlanDto } from './dto/cambiar-plan.dto.js';
import { InvitarDuenoDto } from './dto/invitar-dueno.dto.js';
import { ListarEmpresasDto } from './dto/listar-empresas.dto.js';
import { RegistrarPagoDto } from './dto/registrar-pago.dto.js';
import { SuspenderEmpresaDto } from './dto/suspender-empresa.dto.js';
import { EmpresasPlataformaService } from './empresas-plataforma.service.js';

// Empresas clientes vistas desde el panel de StockAI (HU-01-36).
@Plataforma()
@Controller('plataforma/empresas')
export class EmpresasPlataformaController {
  constructor(
    private readonly empresas: EmpresasPlataformaService,
    private readonly altas: AltaEmpresasService,
  ) {}

  // Alta asistida (HU-01-37).
  @Post()
  crear(
    @SesionPlataformaActual() sesion: SesionPlataformaActiva,
    @Body() dto: AltaEmpresaDto,
  ) {
    return this.altas.crear(sesion.admin.id, dto);
  }

  @Post(':id/invitacion-dueno')
  invitarDueno(
    @Param('id', ParseUUIDPipe) id: string,
    @SesionPlataformaActual() sesion: SesionPlataformaActiva,
    @Body() { email }: InvitarDuenoDto,
  ) {
    return this.altas.invitarDueno(id, sesion.admin.id, email);
  }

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

  // Vuelve atrás la baja que pidió el Dueño (HU-01-33).
  @Delete(':id/baja')
  revertirBaja(
    @Param('id', ParseUUIDPipe) id: string,
    @SesionPlataformaActual() sesion: SesionPlataformaActiva,
  ) {
    return this.empresas.revertirBaja(id, sesion.admin.id);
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
