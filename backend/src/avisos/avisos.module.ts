import { Module } from '@nestjs/common';
import { PermisosModule } from '../permisos/permisos.module.js';
import { SucursalesModule } from '../sucursales/sucursales.module.js';
import { AvisosController } from './avisos.controller.js';
import { AvisosService } from './avisos.service.js';

@Module({
  imports: [PermisosModule, SucursalesModule],
  controllers: [AvisosController],
  providers: [AvisosService],
})
export class AvisosModule {}
