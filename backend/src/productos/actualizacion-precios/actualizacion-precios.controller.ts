import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { EmpresaActual } from '../../auth/empresa-actual.decorator.js';
import { SesionActual } from '../../auth/sesion-actual.decorator.js';
import type { SesionActiva } from '../../auth/sesiones.service.js';
import { RequierePermiso } from '../../permisos/requiere-permiso.decorator.js';
import { RequiereFuncion } from '../../planes/requiere-funcion.decorator.js';
import { ActualizacionPreciosService } from './actualizacion-precios.service.js';
import {
  ActualizarPreciosDto,
  RevisarPreciosDto,
} from './dto/actualizar-precios.dto.js';

// Actualización masiva de precios (HU-02-12). Según qué se actualice, el servicio pide
// además precios.editar o costos.ver.
@RequierePermiso('productos.ver', 'productos.editar')
@RequiereFuncion('PRODUCTOS_AVANZADOS')
@Controller('productos/actualizacion-precios')
export class ActualizacionPreciosController {
  constructor(private readonly actualizacion: ActualizacionPreciosService) {}

  // Cómo quedaría cada producto, sin guardar nada.
  @Post('revision')
  @HttpCode(200)
  revisar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Body() dto: RevisarPreciosDto,
  ) {
    return this.actualizacion.revisar(negocioId, sesion.usuario.id, dto);
  }

  @Post()
  @HttpCode(200)
  actualizar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Body() dto: ActualizarPreciosDto,
  ) {
    return this.actualizacion.actualizar(negocioId, sesion.usuario.id, dto);
  }
}
