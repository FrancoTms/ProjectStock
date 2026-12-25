import {
  applyDecorators,
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  StreamableFile,
  UploadedFile,
  UseFilters,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ArchivoMuyGrandeFilter } from '../../archivos/archivo-muy-grande.filter.js';
import { TIPO_EXCEL } from '../../archivos/excel.js';
import { EmpresaActual } from '../../auth/empresa-actual.decorator.js';
import { SesionActual } from '../../auth/sesion-actual.decorator.js';
import type { SesionActiva } from '../../auth/sesiones.service.js';
import { RequierePermiso } from '../../permisos/requiere-permiso.decorator.js';
import {
  ImportarProductosDto,
  RevisarImportacionDto,
} from './dto/importar-productos.dto.js';
import {
  ARCHIVO_MAXIMO,
  type ArchivoSubido,
  ImportacionProductosService,
  MENSAJE_ARCHIVO_GRANDE,
} from './importacion.service.js';

const RecibeArchivo = () =>
  applyDecorators(
    UseInterceptors(
      FileInterceptor('archivo', {
        limits: { fileSize: ARCHIVO_MAXIMO, files: 1 },
      }),
    ),
    UseFilters(new ArchivoMuyGrandeFilter(MENSAJE_ARCHIVO_GRANDE)),
  );

// Importación de productos desde Excel o CSV (HU-02-15).
@RequierePermiso('productos.ver', 'productos.editar')
@Controller('productos/importacion')
export class ImportacionProductosController {
  constructor(private readonly importacion: ImportacionProductosService) {}

  @Get('plantilla')
  async plantilla(@SesionActual() sesion: SesionActiva) {
    return new StreamableFile(
      await this.importacion.plantilla(sesion.usuario.id),
      {
        type: TIPO_EXCEL,
        disposition: 'attachment; filename="plantilla-productos.xlsx"',
      },
    );
  }

  // Qué se haría con cada fila, sin guardar nada.
  @Post('revision')
  @HttpCode(200)
  @RecibeArchivo()
  revisar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @UploadedFile() archivo: ArchivoSubido | undefined,
    @Body() dto: RevisarImportacionDto,
  ) {
    return this.importacion.revisar(negocioId, sesion.usuario.id, archivo, dto);
  }

  @Post()
  @HttpCode(200)
  @RecibeArchivo()
  importar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @UploadedFile() archivo: ArchivoSubido | undefined,
    @Body() dto: ImportarProductosDto,
  ) {
    return this.importacion.importar(
      negocioId,
      sesion.usuario.id,
      archivo,
      dto,
    );
  }
}
