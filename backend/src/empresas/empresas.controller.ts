import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Patch,
  Post,
  Put,
  StreamableFile,
  UploadedFile,
  UseFilters,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ArchivoMuyGrandeFilter } from '../archivos/archivo-muy-grande.filter.js';
import { EmpresaActual } from '../auth/empresa-actual.decorator.js';
import { SesionActual } from '../auth/sesion-actual.decorator.js';
import type { SesionActiva } from '../auth/sesiones.service.js';
import { SinEmpresa } from '../auth/sin-empresa.decorator.js';
import { RequierePermiso } from '../permisos/requiere-permiso.decorator.js';
import { CrearEmpresaDto } from './dto/crear-empresa.dto.js';
import { EditarEmpresaDto } from './dto/editar-empresa.dto.js';
import { EditarPreferenciasDto } from './dto/editar-preferencias.dto.js';
import {
  EmpresasService,
  LOGO_MAXIMO,
  MENSAJE_LOGO_GRANDE,
} from './empresas.service.js';

// Lo que usa de lo que entrega multer.
type Archivo = { buffer: Buffer };

@Controller('empresas')
export class EmpresasController {
  constructor(private readonly empresas: EmpresasService) {}

  @SinEmpresa()
  @Post()
  crear(@SesionActual() sesion: SesionActiva, @Body() dto: CrearEmpresaDto) {
    return this.empresas.crear(sesion.usuario.id, dto);
  }

  // La empresa sale de la sesión: nunca se pide por id.
  @SinEmpresa()
  @Get('actual')
  actual(@SesionActual() sesion: SesionActiva) {
    return this.empresas.actual(sesion.usuario.negocioId);
  }

  // Ajustes de la empresa (HU-01-18).
  @RequierePermiso('empresa.editar')
  @Get('actual/datos')
  datos(@EmpresaActual() negocioId: string) {
    return this.empresas.datos(negocioId);
  }

  @RequierePermiso('empresa.editar')
  @Patch('actual')
  editar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Body() dto: EditarEmpresaDto,
  ) {
    return this.empresas.editar(negocioId, sesion.usuario.id, dto);
  }

  // Moneda, zona horaria y reglas de operación (HU-01-19). Para usarlas en las
  // pantallas, todo el personal las recibe en GET actual.
  @RequierePermiso('empresa.editar')
  @Get('actual/preferencias')
  preferencias(@EmpresaActual() negocioId: string) {
    return this.empresas.preferencias(negocioId);
  }

  @RequierePermiso('empresa.editar')
  @Patch('actual/preferencias')
  editarPreferencias(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Body() dto: EditarPreferenciasDto,
  ) {
    return this.empresas.editarPreferencias(negocioId, sesion.usuario.id, dto);
  }

  // Primeros pasos de una empresa nueva (HU-01-34).
  @RequierePermiso('empresa.editar')
  @Get('actual/primeros-pasos')
  primerosPasos(@EmpresaActual() negocioId: string) {
    return this.empresas.primerosPasos(negocioId);
  }

  // Lo ve todo el personal: aparece en la barra superior.
  @Get('actual/logo')
  @Header('Cache-Control', 'private, no-cache')
  async logo(@EmpresaActual() negocioId: string) {
    const { logo, tipo } = await this.empresas.logo(negocioId);
    return new StreamableFile(logo, { type: tipo });
  }

  @RequierePermiso('empresa.editar')
  @Put('actual/logo')
  @UseInterceptors(
    FileInterceptor('logo', { limits: { fileSize: LOGO_MAXIMO, files: 1 } }),
  )
  @UseFilters(new ArchivoMuyGrandeFilter(MENSAJE_LOGO_GRANDE))
  guardarLogo(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @UploadedFile() archivo: Archivo | undefined,
  ) {
    return this.empresas.guardarLogo(
      negocioId,
      sesion.usuario.id,
      archivo?.buffer,
    );
  }

  @RequierePermiso('empresa.editar')
  @Delete('actual/logo')
  @HttpCode(204)
  borrarLogo(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
  ) {
    return this.empresas.borrarLogo(negocioId, sesion.usuario.id);
  }
}
