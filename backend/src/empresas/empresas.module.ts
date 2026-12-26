import { Module } from '@nestjs/common';
import { PlanesModule } from '../planes/planes.module.js';
import { ProductosModule } from '../productos/productos.module.js';
import { StockModule } from '../stock/stock.module.js';
import { BajaEmpresaController } from './baja/baja-empresa.controller.js';
import { BajaEmpresaService } from './baja/baja-empresa.service.js';
import { ExportacionEmpresaService } from './baja/exportacion-empresa.service.js';
import { EmpresasController } from './empresas.controller.js';
import { EmpresasService } from './empresas.service.js';

@Module({
  imports: [PlanesModule, ProductosModule, StockModule],
  controllers: [EmpresasController, BajaEmpresaController],
  providers: [EmpresasService, BajaEmpresaService, ExportacionEmpresaService],
})
export class EmpresasModule {}
