import { Module } from '@nestjs/common';
import { ArchivosModule } from '../archivos/archivos.module.js';
import { PermisosModule } from '../permisos/permisos.module.js';
import { PlanesModule } from '../planes/planes.module.js';
import { SucursalesModule } from '../sucursales/sucursales.module.js';
import { DetalleProductosService } from './detalle-productos.service.js';
import { EdicionProductosService } from './edicion-productos.service.js';
import { EstadoProductosService } from './estado-productos.service.js';
import { ImagenProductosService } from './imagen-productos.service.js';
import { ListadoProductosService } from './listado-productos.service.js';
import { ProductosController } from './productos.controller.js';
import { ProductosService } from './productos.service.js';

@Module({
  imports: [ArchivosModule, PermisosModule, PlanesModule, SucursalesModule],
  controllers: [ProductosController],
  providers: [
    DetalleProductosService,
    EdicionProductosService,
    EstadoProductosService,
    ImagenProductosService,
    ProductosService,
    ListadoProductosService,
  ],
})
export class ProductosModule {}
