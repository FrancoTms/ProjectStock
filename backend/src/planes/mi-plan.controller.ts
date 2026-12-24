import { Body, Controller, Delete, Get, Put, Query } from '@nestjs/common';
import { EmpresaActual } from '../auth/empresa-actual.decorator.js';
import { EnModoConsulta } from '../auth/en-modo-consulta.decorator.js';
import { RequierePermiso } from '../permisos/requiere-permiso.decorator.js';
import { BajaPlanService } from './baja-plan.service.js';
import { BajarPlanDto } from './dto/bajar-plan.dto.js';
import { SolicitarPlanDto } from './dto/solicitar-plan.dto.js';
import { MiPlanService } from './mi-plan.service.js';

// Plan de la empresa: solo quien puede gestionarlo (el Dueño) ve precios y
// pide cambios (HU-01-40, HU-01-41 y HU-01-42). También con el plan vencido: es
// lo que hace falta para renovarlo.
@EnModoConsulta()
@RequierePermiso('plan.gestionar')
@Controller('plan')
export class MiPlanController {
  constructor(
    private readonly miPlan: MiPlanService,
    private readonly bajas: BajaPlanService,
  ) {}

  @Get()
  ver(@EmpresaActual() negocioId: string) {
    return this.miPlan.ver(negocioId);
  }

  @Put('solicitud')
  solicitar(
    @EmpresaActual() negocioId: string,
    @Body() { plan }: SolicitarPlanDto,
  ) {
    return this.miPlan.solicitar(negocioId, plan);
  }

  @Delete('solicitud')
  cancelar(@EmpresaActual() negocioId: string) {
    return this.miPlan.cancelar(negocioId);
  }

  // Qué se pierde al bajar, antes de confirmar.
  @Get('baja')
  vistaPreviaBaja(
    @EmpresaActual() negocioId: string,
    @Query() { plan }: SolicitarPlanDto,
  ) {
    return this.bajas.vistaPrevia(negocioId, plan);
  }

  @Put('baja')
  async programarBaja(
    @EmpresaActual() negocioId: string,
    @Body() dto: BajarPlanDto,
  ) {
    await this.bajas.programar(negocioId, dto);
    return this.miPlan.ver(negocioId);
  }

  @Delete('baja')
  async cancelarBaja(@EmpresaActual() negocioId: string) {
    await this.bajas.cancelar(negocioId);
    return this.miPlan.ver(negocioId);
  }
}
