import { Module } from '@nestjs/common';
import { PermisosModule } from '../permisos/permisos.module.js';
import { SucursalesModule } from '../sucursales/sucursales.module.js';
import { AjusteStockService } from './ajuste-stock.service.js';
import { AlertasStockService } from './alertas-stock.service.js';
import { CargaInicialService } from './carga-inicial.service.js';
import { ConsultaStockService } from './consulta-stock.service.js';
import { HistorialStockService } from './historial-stock.service.js';
import { LimitesStockService } from './limites-stock.service.js';
import { StockController } from './stock.controller.js';

@Module({
  imports: [PermisosModule, SucursalesModule],
  controllers: [StockController],
  providers: [
    ConsultaStockService,
    LimitesStockService,
    CargaInicialService,
    AjusteStockService,
    HistorialStockService,
    AlertasStockService,
  ],
})
export class StockModule {}
