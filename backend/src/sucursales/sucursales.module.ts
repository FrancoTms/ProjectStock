import { Module } from '@nestjs/common';
import { PlanesModule } from '../planes/planes.module.js';
import { AccesoSucursalesService } from './acceso-sucursales.service.js';
import { SucursalesController } from './sucursales.controller.js';
import { SucursalesService } from './sucursales.service.js';

@Module({
  imports: [PlanesModule],
  controllers: [SucursalesController],
  providers: [SucursalesService, AccesoSucursalesService],
  exports: [AccesoSucursalesService],
})
export class SucursalesModule {}
