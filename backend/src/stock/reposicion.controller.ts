import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
  StreamableFile,
} from '@nestjs/common';
import { TIPO_EXCEL } from '../archivos/excel.js';
import { EmpresaActual } from '../auth/empresa-actual.decorator.js';
import { EnModoConsulta } from '../auth/en-modo-consulta.decorator.js';
import { SesionActual } from '../auth/sesion-actual.decorator.js';
import type { SesionActiva } from '../auth/sesiones.service.js';
import { RequierePermiso } from '../permisos/requiere-permiso.decorator.js';
import { RequiereFuncion } from '../planes/requiere-funcion.decorator.js';
import {
  ExportarReposicionDto,
  FiltrosReposicionDto,
} from './dto/reposicion.dto.js';
import { ReposicionService } from './reposicion.service.js';

// Qué comprar y cuánto (HU-02-38).
@RequiereFuncion('REPOSICION')
@RequierePermiso('stock.ver')
@Controller('stock/reposicion')
export class ReposicionController {
  constructor(private readonly reposicion: ReposicionService) {}

  // Para la sucursal elegida en la barra superior o, con "todas", para cada una.
  @Get()
  sugerir(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Query() filtros: FiltrosReposicionDto,
  ) {
    return this.reposicion.sugerir(negocioId, sesion.usuario.id, filtros);
  }

  // Con lo que se cambió en la pantalla. No guarda nada: va por POST porque la lista
  // puede ser larga.
  @EnModoConsulta()
  @HttpCode(200)
  @Post('excel')
  async exportar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Body() { productos }: ExportarReposicionDto,
  ) {
    const archivo = await this.reposicion.exportar(
      negocioId,
      sesion.usuario.id,
      productos,
    );
    return new StreamableFile(archivo, {
      type: TIPO_EXCEL,
      disposition: 'attachment; filename="reposicion.xlsx"',
    });
  }
}
