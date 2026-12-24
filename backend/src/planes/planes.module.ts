import { Module } from '@nestjs/common';
import { CorreoModule } from '../correo/correo.module.js';
import { BajaPlanService } from './baja-plan.service.js';
import { ControlPlanService } from './control-plan.service.js';
import { MiPlanController } from './mi-plan.controller.js';
import { MiPlanService } from './mi-plan.service.js';
import { PlanesController } from './planes.controller.js';
import { PlanesService } from './planes.service.js';
import { VencimientoPlanService } from './vencimiento-plan.service.js';

@Module({
  imports: [CorreoModule],
  controllers: [PlanesController, MiPlanController],
  providers: [
    PlanesService,
    ControlPlanService,
    MiPlanService,
    BajaPlanService,
    VencimientoPlanService,
  ],
  exports: [PlanesService, ControlPlanService, BajaPlanService],
})
export class PlanesModule {}
