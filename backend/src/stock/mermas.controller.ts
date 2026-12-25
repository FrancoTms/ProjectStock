import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { EmpresaActual } from '../auth/empresa-actual.decorator.js';
import { SesionActual } from '../auth/sesion-actual.decorator.js';
import type { SesionActiva } from '../auth/sesiones.service.js';
import { RequierePermiso } from '../permisos/requiere-permiso.decorator.js';
import { RequiereFuncion } from '../planes/requiere-funcion.decorator.js';
import { AjusteStockService } from './ajuste-stock.service.js';
import { BuscarParaMoverDto } from './dto/ajustar-stock.dto.js';
import { FiltrosMermasDto, RegistrarMermaDto } from './dto/mermas.dto.js';
import { MermasService } from './mermas.service.js';

// Roturas, vencidos, robos y consumo propio (HU-02-26). Para agregar los productos con
// el lector se usa la misma ruta que en los ajustes.
@RequiereFuncion('CONTROL_INVENTARIO')
@Controller('stock/mermas')
export class MermasController {
  constructor(
    private readonly mermas: MermasService,
    private readonly ajustes: AjusteStockService,
  ) {}

  // Cuánto se perdió en la sucursal elegida en la barra superior o, con "todas", en
  // cada una.
  @RequierePermiso('stock.reportes')
  @Get()
  totales(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Query() filtros: FiltrosMermasDto,
  ) {
    return this.mermas.totales(negocioId, sesion.usuario.id, filtros);
  }

  // Los que coinciden con lo que se escribe, con lo que hay en esa sucursal.
  @RequierePermiso('stock.ver', 'stock.ajustar')
  @Get('productos')
  productos(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Query() dto: BuscarParaMoverDto,
  ) {
    return this.ajustes.buscar(negocioId, sesion.usuario.id, dto);
  }

  @RequierePermiso('stock.ver', 'stock.ajustar')
  @HttpCode(204)
  @Post()
  registrar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Body() dto: RegistrarMermaDto,
  ) {
    return this.mermas.registrar(negocioId, sesion.usuario.id, dto);
  }
}
