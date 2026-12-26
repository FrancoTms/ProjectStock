import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { EmpresaActual } from '../auth/empresa-actual.decorator.js';
import { SesionActual } from '../auth/sesion-actual.decorator.js';
import type { SesionActiva } from '../auth/sesiones.service.js';
import { RequierePermiso } from '../permisos/requiere-permiso.decorator.js';
import { RequiereFuncion } from '../planes/requiere-funcion.decorator.js';
import { ListarReservasDto, ReservarDto } from './dto/reservas.dto.js';
import { ReservasService } from './reservas.service.js';

// Reserva de stock para un cliente (HU-02-42). Verlas y cancelarlas no depende del plan:
// si la empresa baja de plan con reservas vigentes, las tiene que poder liberar.
@RequierePermiso('stock.ver')
@Controller('stock/reservas')
export class ReservasController {
  constructor(private readonly reservas: ReservasService) {}

  // Las de la sucursal elegida en la barra superior o, con "todas", las de cada una.
  @Get()
  listar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Query() filtros: ListarReservasDto,
  ) {
    return this.reservas.listar(negocioId, sesion.usuario.id, filtros);
  }

  // Devuelve cuánto queda disponible.
  @RequierePermiso('stock.reservar')
  @RequiereFuncion('REPOSICION')
  @Post()
  reservar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Body() dto: ReservarDto,
  ) {
    return this.reservas.reservar(negocioId, sesion.usuario.id, dto);
  }

  @RequierePermiso('stock.reservar')
  @HttpCode(204)
  @Post(':id/cancelacion')
  cancelar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id') id: string,
  ) {
    return this.reservas.cancelar(negocioId, sesion.usuario.id, id);
  }
}
