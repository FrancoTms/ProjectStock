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
import { NoRenuevaSesion } from '../auth/no-renueva-sesion.decorator.js';
import { SesionActual } from '../auth/sesion-actual.decorator.js';
import type { SesionActiva } from '../auth/sesiones.service.js';
import { RequierePermiso } from '../permisos/requiere-permiso.decorator.js';
import { RequiereFuncion } from '../planes/requiere-funcion.decorator.js';
import { BuscarCodigoDto } from '../productos/dto/buscar-codigo.dto.js';
import {
  AprobarRecuentoDto,
  BuscarParaContarDto,
  ContarDto,
  FinalizarRecuentoDto,
  IniciarRecuentoDto,
  ListarAContarDto,
  ListarRecuentosDto,
  RecontarDto,
} from './dto/recuentos.dto.js';
import { RecuentosService } from './recuentos.service.js';
import { RevisionRecuentosService } from './revision-recuentos.service.js';

// Recuentos de inventario (HU-02-33). No pide stock.ver: se puede dejar contar a quien
// no tiene que ver cuánto hay.
@RequierePermiso('recuentos.hacer')
@RequiereFuncion('CONTROL_INVENTARIO')
@Controller('stock/recuentos')
export class RecuentosController {
  constructor(
    private readonly recuentos: RecuentosService,
    private readonly revision: RevisionRecuentosService,
  ) {}

  // Los de la sucursal elegida en la barra superior; con "todas", los de cada una.
  @Get()
  listar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Query() filtros: ListarRecuentosDto,
  ) {
    return this.recuentos.listar(negocioId, sesion.usuario.id, filtros);
  }

  @Get('opciones')
  opciones(@EmpresaActual() negocioId: string) {
    return this.recuentos.opciones(negocioId);
  }

  // Los que coinciden con lo que se escribe, para elegir cuáles contar.
  @Get('productos')
  productos(
    @EmpresaActual() negocioId: string,
    @Query() dto: BuscarParaContarDto,
  ) {
    return this.recuentos.productos(negocioId, dto);
  }

  @Get('por-codigo')
  porCodigo(@EmpresaActual() negocioId: string, @Query() dto: BuscarCodigoDto) {
    return this.recuentos.porCodigo(negocioId, dto);
  }

  @Post()
  iniciar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Body() dto: IniciarRecuentoDto,
  ) {
    return this.recuentos.iniciar(negocioId, sesion.usuario.id, dto);
  }

  // La pantalla repite sola esta consulta y la que sigue, para mostrar lo que cuentan
  // los demás.
  @NoRenuevaSesion()
  @Get(':id')
  ver(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id') id: string,
  ) {
    return this.recuentos.ver(negocioId, sesion.usuario.id, id);
  }

  @NoRenuevaSesion()
  @Get(':id/productos')
  aContar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id') id: string,
    @Query() filtros: ListarAContarDto,
  ) {
    return this.recuentos.aContar(negocioId, sesion.usuario.id, id, filtros);
  }

  // Suma 1 a lo que se escaneó (HU-02-20).
  @HttpCode(200)
  @Post(':id/escaneos')
  escanear(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id') id: string,
    @Body() dto: BuscarCodigoDto,
  ) {
    return this.recuentos.escanear(negocioId, sesion.usuario.id, id, dto);
  }

  @Put(':id/productos/:productoId')
  contar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id') id: string,
    @Param('productoId') productoId: string,
    @Body() dto: ContarDto,
  ) {
    return this.recuentos.contar(
      negocioId,
      sesion.usuario.id,
      id,
      productoId,
      dto,
    );
  }

  @HttpCode(204)
  @Post(':id/finalizacion')
  finalizar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id') id: string,
    @Body() dto: FinalizarRecuentoDto,
  ) {
    return this.recuentos.finalizar(negocioId, sesion.usuario.id, id, dto);
  }

  @HttpCode(204)
  @Post(':id/cancelacion')
  cancelar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id') id: string,
  ) {
    return this.recuentos.cancelar(negocioId, sesion.usuario.id, id);
  }

  // Revisar las diferencias (HU-02-34): aprobarlas, volver a contar o descartarlo.
  @RequierePermiso('recuentos.aprobar')
  @HttpCode(200)
  @Post(':id/aprobacion')
  aprobar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id') id: string,
    @Body() dto: AprobarRecuentoDto,
  ) {
    return this.revision.aprobar(negocioId, sesion.usuario.id, id, dto);
  }

  @RequierePermiso('recuentos.aprobar')
  @HttpCode(204)
  @Post(':id/reconteo')
  recontar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id') id: string,
    @Body() dto: RecontarDto,
  ) {
    return this.revision.recontar(negocioId, sesion.usuario.id, id, dto);
  }

  @RequierePermiso('recuentos.aprobar')
  @HttpCode(204)
  @Post(':id/descarte')
  descartar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id') id: string,
  ) {
    return this.revision.descartar(negocioId, sesion.usuario.id, id);
  }
}
