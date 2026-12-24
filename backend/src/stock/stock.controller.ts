import { Controller, Get, Query } from '@nestjs/common';
import { EmpresaActual } from '../auth/empresa-actual.decorator.js';
import { SesionActual } from '../auth/sesion-actual.decorator.js';
import type { SesionActiva } from '../auth/sesiones.service.js';
import { RequierePermiso } from '../permisos/requiere-permiso.decorator.js';
import { ConsultaStockService } from './consulta-stock.service.js';
import { ConsultarStockDto } from './dto/consultar-stock.dto.js';

@RequierePermiso('stock.ver')
@Controller('stock')
export class StockController {
  constructor(private readonly consulta: ConsultaStockService) {}

  // El de la sucursal elegida en la barra superior o, con "todas", el total y el
  // detalle de cada una (HU-02-23).
  @Get()
  consultar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Query() filtros: ConsultarStockDto,
  ) {
    return this.consulta.consultar(negocioId, sesion.usuario.id, filtros);
  }
}
