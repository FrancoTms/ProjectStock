import { Module } from '@nestjs/common';
import { PlanesModule } from '../planes/planes.module.js';
import { PermisosController } from './permisos.controller.js';
import { PermisosService } from './permisos.service.js';
import { RolesController } from './roles.controller.js';
import { RolesService } from './roles.service.js';

@Module({
  imports: [PlanesModule],
  controllers: [PermisosController, RolesController],
  providers: [PermisosService, RolesService],
  exports: [PermisosService],
})
export class PermisosModule {}
