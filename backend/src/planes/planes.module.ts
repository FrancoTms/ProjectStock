import { Module } from '@nestjs/common';
import { ControlPlanService } from './control-plan.service.js';
import { PlanesController } from './planes.controller.js';
import { PlanesService } from './planes.service.js';

@Module({
  controllers: [PlanesController],
  providers: [PlanesService, ControlPlanService],
  exports: [PlanesService, ControlPlanService],
})
export class PlanesModule {}
