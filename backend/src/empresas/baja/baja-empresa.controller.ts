import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
  StreamableFile,
} from '@nestjs/common';
import { EmpresaActual } from '../../auth/empresa-actual.decorator.js';
import { EnModoConsulta } from '../../auth/en-modo-consulta.decorator.js';
import { SesionActual } from '../../auth/sesion-actual.decorator.js';
import type { SesionActiva } from '../../auth/sesiones.service.js';
import { RequierePermiso } from '../../permisos/requiere-permiso.decorator.js';
import { BajaEmpresaService } from './baja-empresa.service.js';
import { DarDeBajaDto } from './dto/dar-de-baja.dto.js';
import { ExportarEmpresaDto } from './dto/exportar-empresa.dto.js';
import { ExportacionEmpresaService } from './exportacion-empresa.service.js';

// Baja de la empresa y descarga de sus datos (HU-01-33). Solo el Dueño: lo controlan los
// servicios. No dependen del plan ni de que esté al día.
@RequierePermiso('empresa.editar')
@Controller('empresas/actual')
export class BajaEmpresaController {
  constructor(
    private readonly bajas: BajaEmpresaService,
    private readonly exportacion: ExportacionEmpresaService,
  ) {}

  @Get('exportacion')
  async exportar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Query() { formato }: ExportarEmpresaDto,
  ) {
    await this.bajas.exigirDueno(negocioId, sesion.usuario.id);
    const { archivo, tipo, nombre } = await this.exportacion.exportar(
      negocioId,
      sesion.usuario.id,
      formato,
    );
    return new StreamableFile(archivo, {
      type: tipo,
      disposition: `attachment; filename="${nombre}"`,
    });
  }

  @EnModoConsulta()
  @Post('baja')
  @HttpCode(204)
  darDeBaja(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Body() dto: DarDeBajaDto,
  ) {
    return this.bajas.darDeBaja(negocioId, sesion.usuario.id, dto);
  }
}
