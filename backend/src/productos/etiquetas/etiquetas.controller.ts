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
import { RequiereFuncion } from '../../planes/requiere-funcion.decorator.js';
import { BuscarCodigoDto } from '../dto/buscar-codigo.dto.js';
import { TIPO_PDF } from './crear-pdf.js';
import {
  BuscarParaEtiquetasDto,
  GenerarCodigosDto,
  ImprimirEtiquetasDto,
} from './dto/etiquetas.dto.js';
import { EtiquetasService } from './etiquetas.service.js';

// Etiquetas con el nombre, el precio y el código de barras (HU-02-22).
@RequierePermiso('productos.ver')
@RequiereFuncion('PRODUCTOS_AVANZADOS')
@Controller('productos/etiquetas')
export class EtiquetasController {
  constructor(private readonly etiquetas: EtiquetasService) {}

  @Get('productos')
  productos(
    @EmpresaActual() negocioId: string,
    @Query() filtros: BuscarParaEtiquetasDto,
  ) {
    return this.etiquetas.productos(negocioId, filtros);
  }

  @Get('por-codigo')
  porCodigo(
    @EmpresaActual() negocioId: string,
    @Query() { codigo }: BuscarCodigoDto,
  ) {
    return this.etiquetas.porCodigo(negocioId, codigo);
  }

  // Un código interno para cada uno que no tenga.
  @RequierePermiso('productos.ver', 'productos.editar')
  @Post('codigos')
  @HttpCode(200)
  generarCodigos(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Body() { productoIds }: GenerarCodigosDto,
  ) {
    return this.etiquetas.generarCodigos(
      negocioId,
      sesion.usuario.id,
      productoIds,
    );
  }

  // No guarda nada: va por POST porque la lista puede ser larga.
  @EnModoConsulta()
  @Post('pdf')
  @HttpCode(200)
  async imprimir(
    @EmpresaActual() negocioId: string,
    @Body() dto: ImprimirEtiquetasDto,
  ) {
    return new StreamableFile(await this.etiquetas.imprimir(negocioId, dto), {
      type: TIPO_PDF,
      disposition: 'attachment; filename="etiquetas.pdf"',
    });
  }
}
