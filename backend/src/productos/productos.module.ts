import { Module } from '@nestjs/common';
import { ArchivosModule } from '../archivos/archivos.module.js';
import { PermisosModule } from '../permisos/permisos.module.js';
import { PlanesModule } from '../planes/planes.module.js';
import { SucursalesModule } from '../sucursales/sucursales.module.js';
import { ActualizacionPreciosController } from './actualizacion-precios/actualizacion-precios.controller.js';
import { ActualizacionPreciosService } from './actualizacion-precios/actualizacion-precios.service.js';
import { DetalleProductosService } from './detalle-productos.service.js';
import { EdicionProductosService } from './edicion-productos.service.js';
import { EstadoProductosService } from './estado-productos.service.js';
import { EtiquetasController } from './etiquetas/etiquetas.controller.js';
import { EtiquetasService } from './etiquetas/etiquetas.service.js';
import { ExportacionProductosService } from './exportacion-productos.service.js';
import { HistorialPreciosService } from './historial-precios.service.js';
import { ImagenProductosService } from './imagen-productos.service.js';
import { ImportacionProductosController } from './importacion/importacion.controller.js';
import { ImportacionProductosService } from './importacion/importacion.service.js';
import { ListadoProductosService } from './listado-productos.service.js';
import { PresentacionesService } from './presentaciones.service.js';
import { ProductosController } from './productos.controller.js';
import { ProductosService } from './productos.service.js';

@Module({
  imports: [ArchivosModule, PermisosModule, PlanesModule, SucursalesModule],
  controllers: [
    ActualizacionPreciosController,
    EtiquetasController,
    ImportacionProductosController,
    ProductosController,
  ],
  providers: [
    ActualizacionPreciosService,
    DetalleProductosService,
    EdicionProductosService,
    EstadoProductosService,
    EtiquetasService,
    ExportacionProductosService,
    HistorialPreciosService,
    ImagenProductosService,
    ImportacionProductosService,
    PresentacionesService,
    ProductosService,
    ListadoProductosService,
  ],
  exports: [ExportacionProductosService],
})
export class ProductosModule {}
