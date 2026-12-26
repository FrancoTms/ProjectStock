import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { EmpresaActual } from '../auth/empresa-actual.decorator.js';
import { SesionActual } from '../auth/sesion-actual.decorator.js';
import type { SesionActiva } from '../auth/sesiones.service.js';
import { RequierePermiso } from '../permisos/requiere-permiso.decorator.js';
import { RequiereFuncion } from '../planes/requiere-funcion.decorator.js';
import { AjusteStockService } from './ajuste-stock.service.js';
import {
  BuscarParaMoverDto,
  ProductoPorCodigoDto,
} from './dto/ajustar-stock.dto.js';
import {
  CambiarFechaEstimadaDto,
  EnviarTransferenciaDto,
  ListarTransferenciasDto,
  RecibirTransferenciaDto,
} from './dto/transferencias.dto.js';
import { TransferenciasService } from './transferencias.service.js';

// Transferencias entre sucursales (HU-02-31). Verla, recibirla y cancelarla no dependen
// del plan: si la empresa baja de plan con mercadería en tránsito, la tiene que poder
// cerrar.
@RequierePermiso('stock.ver')
@Controller('stock/transferencias')
export class TransferenciasController {
  constructor(
    private readonly transferencias: TransferenciasService,
    private readonly ajustes: AjusteStockService,
  ) {}

  // Las que salen de la sucursal elegida en la barra superior o van hacia ella; con
  // "todas", las de cada una.
  @RequierePermiso('stock.transferir')
  @RequiereFuncion('TRANSFERENCIAS')
  @Get()
  listar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Query() filtros: ListarTransferenciasDto,
  ) {
    return this.transferencias.listar(negocioId, sesion.usuario.id, filtros);
  }

  @RequierePermiso('stock.transferir')
  @RequiereFuncion('TRANSFERENCIAS')
  @Get('destinos')
  destinos(@EmpresaActual() negocioId: string) {
    return this.transferencias.destinos(negocioId);
  }

  // Los que coinciden con lo que se escribe, con lo que hay en el origen.
  @RequierePermiso('stock.transferir')
  @RequiereFuncion('TRANSFERENCIAS')
  @Get('productos')
  productos(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Query() dto: BuscarParaMoverDto,
  ) {
    return this.ajustes.buscar(negocioId, sesion.usuario.id, dto, 'transferir');
  }

  // El que se escaneó, con lo que hay en el origen (HU-02-20).
  @RequierePermiso('stock.transferir')
  @RequiereFuncion('TRANSFERENCIAS')
  @Get('por-codigo')
  porCodigo(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Query() dto: ProductoPorCodigoDto,
  ) {
    return this.ajustes.porCodigo(
      negocioId,
      sesion.usuario.id,
      dto,
      'transferir',
    );
  }

  @RequierePermiso('stock.transferir')
  @RequiereFuncion('TRANSFERENCIAS')
  @Post()
  enviar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Body() dto: EnviarTransferenciaDto,
  ) {
    return this.transferencias.enviar(negocioId, sesion.usuario.id, dto);
  }

  // Alcanza con ver el stock: se abre desde sus movimientos (HU-02-29).
  @Get(':id')
  ver(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id') id: string,
  ) {
    return this.transferencias.ver(negocioId, sesion.usuario.id, id);
  }

  // Si se atrasó o se adelantó (HU-02-41), desde cualquiera de las dos sucursales.
  @RequierePermiso('stock.transferir')
  @HttpCode(204)
  @Put(':id/fecha-estimada')
  cambiarFecha(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id') id: string,
    @Body() { fechaEstimada }: CambiarFechaEstimadaDto,
  ) {
    return this.transferencias.cambiarFecha(
      negocioId,
      sesion.usuario.id,
      id,
      fechaEstimada ?? null,
    );
  }

  // Completa o indicando de qué llegó menos (HU-02-32).
  @RequierePermiso('stock.transferir')
  @HttpCode(204)
  @Post(':id/recepcion')
  recibir(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id') id: string,
    @Body() dto: RecibirTransferenciaDto,
  ) {
    return this.transferencias.recibir(negocioId, sesion.usuario.id, id, dto);
  }

  @RequierePermiso('stock.transferir')
  @HttpCode(204)
  @Post(':id/cancelacion')
  cancelar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id') id: string,
  ) {
    return this.transferencias.cancelar(negocioId, sesion.usuario.id, id);
  }
}
