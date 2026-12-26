import { Controller, Get, Query, StreamableFile } from '@nestjs/common';
import { TIPO_EXCEL } from '../archivos/excel.js';
import { EmpresaActual } from '../auth/empresa-actual.decorator.js';
import { SesionActual } from '../auth/sesion-actual.decorator.js';
import type { SesionActiva } from '../auth/sesiones.service.js';
import { RequierePermiso } from '../permisos/requiere-permiso.decorator.js';
import { RequiereFuncion } from '../planes/requiere-funcion.decorator.js';
import {
  FiltrosValorizacionDto,
  ListarAparteDto,
} from './dto/valorizacion.dto.js';
import { ValorizacionService } from './valorizacion.service.js';

// Cuánto dinero hay en mercadería (HU-02-44). Todo el reporte sale del costo: no alcanza
// con poder ver los reportes.
@RequiereFuncion('REPORTE_VALORIZACION')
@RequierePermiso('stock.reportes', 'costos.ver')
@Controller('stock/valorizacion')
export class ValorizacionController {
  constructor(private readonly valorizacion: ValorizacionService) {}

  @Get()
  totales(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Query() filtros: FiltrosValorizacionDto,
  ) {
    return this.valorizacion.totales(negocioId, sesion.usuario.id, filtros);
  }

  // Los que no suman: sin costo cargado o con stock negativo.
  @Get('aparte')
  aparte(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Query() filtros: ListarAparteDto,
  ) {
    return this.valorizacion.aparte(negocioId, sesion.usuario.id, filtros);
  }

  @Get('excel')
  async exportar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Query() filtros: FiltrosValorizacionDto,
  ) {
    const archivo = await this.valorizacion.exportar(
      negocioId,
      sesion.usuario.id,
      filtros,
    );
    return new StreamableFile(archivo, {
      type: TIPO_EXCEL,
      disposition: 'attachment; filename="valorizacion.xlsx"',
    });
  }
}
