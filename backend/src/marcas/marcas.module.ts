import { Module } from '@nestjs/common';
import { PermisosModule } from '../permisos/permisos.module.js';
import { PlanesModule } from '../planes/planes.module.js';
import { MarcasController } from './marcas.controller.js';
import { MarcasService } from './marcas.service.js';

@Module({
  imports: [PermisosModule, PlanesModule],
  controllers: [MarcasController],
  providers: [MarcasService],
})
export class MarcasModule {}
