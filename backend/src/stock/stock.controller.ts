import { Body, Controller, Get, HttpCode, Put, Query } from '@nestjs/common';
import { EmpresaActual } from '../auth/empresa-actual.decorator.js';
import { SesionActual } from '../auth/sesion-actual.decorator.js';
import type { SesionActiva } from '../auth/sesiones.service.js';
import { RequierePermiso } from '../permisos/requiere-permiso.decorator.js';
import { ConsultaStockService } from './consulta-stock.service.js';
import { ConsultarStockDto } from './dto/consultar-stock.dto.js';
import { DefinirLimitesDto } from './dto/definir-limites.dto.js';
import { LimitesStockService } from './limites-stock.service.js';

@RequierePermiso('stock.ver')
@Controller('stock')
export class StockController {
  constructor(
    private readonly consulta: ConsultaStockService,
    private readonly limites: LimitesStockService,
  ) {}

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

  // Mínimo y máximo, en uno o varios productos y sucursales (HU-02-35).
  @RequierePermiso('stock.ajustar')
  @HttpCode(204)
  @Put('limites')
  definirLimites(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Body() dto: DefinirLimitesDto,
  ) {
    return this.limites.definir(negocioId, sesion.usuario.id, dto);
  }
}
