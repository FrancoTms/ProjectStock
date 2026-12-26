import { Module } from '@nestjs/common';
import { PermisosModule } from '../permisos/permisos.module.js';
import { PlanesModule } from '../planes/planes.module.js';
import { SucursalesModule } from '../sucursales/sucursales.module.js';
import { AjusteStockService } from './ajuste-stock.service.js';
import { AlertasStockService } from './alertas-stock.service.js';
import { AnulacionMovimientosService } from './anulacion-movimientos.service.js';
import { AvisosVencimientoService } from './avisos-vencimiento.service.js';
import { CargaInicialService } from './carga-inicial.service.js';
import { ConsultaStockService } from './consulta-stock.service.js';
import { HistorialStockService } from './historial-stock.service.js';
import { LimitesStockService } from './limites-stock.service.js';
import { LotesService } from './lotes.service.js';
import { MermasController } from './mermas.controller.js';
import { MermasService } from './mermas.service.js';
import { PorLlegarService } from './por-llegar.service.js';
import { RecuentosController } from './recuentos.controller.js';
import { RecuentosService } from './recuentos.service.js';
import { ReposicionController } from './reposicion.controller.js';
import { ReposicionService } from './reposicion.service.js';
import { ReservasController } from './reservas.controller.js';
import { ReservasService } from './reservas.service.js';
import { RevisionRecuentosService } from './revision-recuentos.service.js';
import { StockController } from './stock.controller.js';
import { TransferenciasController } from './transferencias.controller.js';
import { TransferenciasService } from './transferencias.service.js';
import { UbicacionStockService } from './ubicacion-stock.service.js';
import { ValorizacionController } from './valorizacion.controller.js';
import { ValorizacionService } from './valorizacion.service.js';
import { VencimientosService } from './vencimientos.service.js';

@Module({
  imports: [PermisosModule, PlanesModule, SucursalesModule],
  controllers: [
    StockController,
    MermasController,
    TransferenciasController,
    RecuentosController,
    ValorizacionController,
    ReposicionController,
    ReservasController,
  ],
  providers: [
    ConsultaStockService,
    LimitesStockService,
    UbicacionStockService,
    CargaInicialService,
    AjusteStockService,
    LotesService,
    VencimientosService,
    AvisosVencimientoService,
    AnulacionMovimientosService,
    MermasService,
    HistorialStockService,
    AlertasStockService,
    PorLlegarService,
    TransferenciasService,
    RecuentosService,
    RevisionRecuentosService,
    ValorizacionService,
    ReposicionService,
    ReservasService,
  ],
  exports: [HistorialStockService],
})
export class StockModule {}
