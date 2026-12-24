import { Module } from '@nestjs/common';
import { PlanesModule } from '../planes/planes.module.js';
import { EmpresasController } from './empresas.controller.js';
import { EmpresasService } from './empresas.service.js';

@Module({
  imports: [PlanesModule],
  controllers: [EmpresasController],
  providers: [EmpresasService],
})
export class EmpresasModule {}
