import { Module } from '@nestjs/common';
import { PermisosModule } from '../permisos/permisos.module.js';
import { PlanesModule } from '../planes/planes.module.js';
import { ProductosController } from './productos.controller.js';
import { ProductosService } from './productos.service.js';

@Module({
  imports: [PermisosModule, PlanesModule],
  controllers: [ProductosController],
  providers: [ProductosService],
})
export class ProductosModule {}
