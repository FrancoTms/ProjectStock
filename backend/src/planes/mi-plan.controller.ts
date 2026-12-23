import { Body, Controller, Delete, Get, Put } from '@nestjs/common';
import { EmpresaActual } from '../auth/empresa-actual.decorator.js';
import { RequierePermiso } from '../permisos/requiere-permiso.decorator.js';
import { SolicitarPlanDto } from './dto/solicitar-plan.dto.js';
import { MiPlanService } from './mi-plan.service.js';

// Plan de la empresa: solo quien puede gestionarlo (el Dueño) ve precios y
// pide cambios (HU-01-40 y HU-01-41).
@RequierePermiso('plan.gestionar')
@Controller('plan')
export class MiPlanController {
  constructor(private readonly miPlan: MiPlanService) {}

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
}
