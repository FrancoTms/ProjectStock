import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  StreamableFile,
} from '@nestjs/common';
import { EmpresaActual } from '../auth/empresa-actual.decorator.js';
import { SesionActual } from '../auth/sesion-actual.decorator.js';
import type { SesionActiva } from '../auth/sesiones.service.js';
import { TIPO_EXCEL } from '../archivos/excel.js';
import { RequierePermiso } from '../permisos/requiere-permiso.decorator.js';
import { FiltrosDeListadoDto } from '../productos/dto/filtros-de-listado.dto.js';
import { AjusteStockService } from './ajuste-stock.service.js';
import { AlertasStockService } from './alertas-stock.service.js';
import { AnulacionMovimientosService } from './anulacion-movimientos.service.js';
import { CargaInicialService } from './carga-inicial.service.js';
import { ConsultaStockService } from './consulta-stock.service.js';
import {
  AjustarStockDto,
  AjustarVariosDto,
  ProductoPorCodigoDto,
} from './dto/ajustar-stock.dto.js';
import { AnularMovimientoDto } from './dto/anular-movimiento.dto.js';
import {
  CargarStockInicialDto,
  ListarCargaInicialDto,
} from './dto/carga-inicial.dto.js';
import { ConsultarStockDto } from './dto/consultar-stock.dto.js';
import { DefinirLimitesDto } from './dto/definir-limites.dto.js';
import { DefinirUbicacionDto } from './dto/definir-ubicacion.dto.js';
import { FiltrosHistorialDto } from './dto/filtros-historial.dto.js';
import { IdentificarLotesDto, VerLotesDto } from './dto/lotes.dto.js';
import { FiltrosVencimientosDto } from './dto/vencimientos.dto.js';
import { HistorialStockService } from './historial-stock.service.js';
import { LimitesStockService } from './limites-stock.service.js';
import { LotesService } from './lotes.service.js';
import { PorLlegarService } from './por-llegar.service.js';
import { UbicacionStockService } from './ubicacion-stock.service.js';
import { VencimientosService } from './vencimientos.service.js';

@RequierePermiso('stock.ver')
@Controller('stock')
export class StockController {
  constructor(
    private readonly consulta: ConsultaStockService,
    private readonly limites: LimitesStockService,
    private readonly ubicaciones: UbicacionStockService,
    private readonly inicial: CargaInicialService,
    private readonly ajustes: AjusteStockService,
    private readonly historial: HistorialStockService,
    private readonly alertas: AlertasStockService,
    private readonly anulaciones: AnulacionMovimientosService,
    private readonly enCamino: PorLlegarService,
    private readonly lotes: LotesService,
    private readonly vencimientos: VencimientosService,
  ) {}

  // El de la sucursal elegida en la barra superior o, con "todas", el total y el
  // detalle de cada una (HU-02-23).
  @Get()
  consultar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Query() filtros: ConsultarStockDto,
  ) {
    return this.consulta.consultar(negocioId, sesion.usuario.id, filtros);
  }

  // Lo que hay que reponer en esas mismas sucursales, por urgencia (HU-02-37).
  @Get('critico')
  critico(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Query() filtros: FiltrosDeListadoDto,
  ) {
    return this.consulta.critico(negocioId, sesion.usuario.id, filtros);
  }

  // Las alertas de stock mínimo activas en esas mismas sucursales (HU-02-36).
  @Get('alertas')
  listarAlertas(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Query() filtros: FiltrosDeListadoDto,
  ) {
    return this.alertas.listar(negocioId, sesion.usuario.id, filtros);
  }

  // Lo que está en camino a esas mismas sucursales, primero lo que llega antes
  // (HU-02-41).
  @Get('por-llegar')
  porLlegar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Query() filtros: FiltrosDeListadoDto,
  ) {
    return this.enCamino.listar(negocioId, sesion.usuario.id, filtros);
  }

  // Los lotes que hay de un producto en una sucursal, primero lo que vence antes
  // (HU-02-39).
  @Get('lotes')
  verLotes(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Query() dto: VerLotesDto,
  ) {
    return this.lotes.ver(negocioId, sesion.usuario.id, dto);
  }

  // Los lotes vencidos y por vencer en esas mismas sucursales, primero lo que vence antes
  // (HU-02-40).
  @Get('vencimientos')
  listarVencimientos(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Query() filtros: FiltrosVencimientosDto,
  ) {
    return this.vencimientos.listar(negocioId, sesion.usuario.id, filtros);
  }

  // De qué lotes es lo que está sin lote. Devuelve cuánto queda así.
  @RequierePermiso('stock.ajustar')
  @HttpCode(200)
  @Post('lotes')
  identificarLotes(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Body() dto: IdentificarLotesDto,
  ) {
    return this.lotes.identificar(negocioId, sesion.usuario.id, dto);
  }

  // Todas las entradas y salidas en esas mismas sucursales, primero las últimas
  // (HU-02-29). Solo lectura, a propósito.
  @Get('movimientos')
  movimientos(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Query() filtros: FiltrosHistorialDto,
  ) {
    return this.historial.listar(negocioId, sesion.usuario.id, filtros);
  }

  // Quiénes movieron stock, para elegir en el filtro.
  @Get('movimientos/usuarios')
  usuariosConMovimientos(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
  ) {
    return this.historial.usuarios(negocioId, sesion.usuario.id);
  }

  // Los que coinciden con los filtros, no solo los de una página.
  @Get('movimientos/excel')
  async exportarMovimientos(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Query() filtros: FiltrosHistorialDto,
  ) {
    const archivo = await this.historial.exportar(
      negocioId,
      sesion.usuario.id,
      filtros,
    );
    return new StreamableFile(archivo, {
      type: TIPO_EXCEL,
      disposition: 'attachment; filename="movimientos.xlsx"',
    });
  }

  // Revierte un ajuste o una merma cargados por error (HU-02-30). Devuelve cuánto quedó.
  @RequierePermiso('stock.ajustar')
  @HttpCode(200)
  @Post('movimientos/:id/anulacion')
  anularMovimiento(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id') id: string,
    @Body() { motivo }: AnularMovimientoDto,
  ) {
    return this.anulaciones.anular(negocioId, sesion.usuario.id, id, motivo);
  }

  // Mínimo y máximo, en uno o varios productos y sucursales (HU-02-35).
  @RequierePermiso('stock.ajustar')
  @HttpCode(204)
  @Put('limites')
  definirLimites(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Body() dto: DefinirLimitesDto,
  ) {
    return this.limites.definir(negocioId, sesion.usuario.id, dto);
  }

  // En qué góndola o estante está un producto en una sucursal (HU-02-43).
  @RequierePermiso('stock.ajustar')
  @HttpCode(204)
  @Put('ubicacion')
  definirUbicacion(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Body() dto: DefinirUbicacionDto,
  ) {
    return this.ubicaciones.definir(negocioId, sesion.usuario.id, dto);
  }

  // Los productos de una sucursal, primero los que todavía no tienen movimientos
  // (HU-02-24).
  @RequierePermiso('stock.ajustar')
  @Get('carga-inicial')
  listarCargaInicial(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Query() filtros: ListarCargaInicialDto,
  ) {
    return this.inicial.listar(negocioId, sesion.usuario.id, filtros);
  }

  @RequierePermiso('stock.ajustar')
  @HttpCode(204)
  @Post('carga-inicial')
  cargarInicial(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Body() dto: CargarStockInicialDto,
  ) {
    return this.inicial.cargar(negocioId, sesion.usuario.id, dto);
  }

  // Corregir el stock de un producto en una sucursal (HU-02-25). Devuelve cuánto
  // quedó.
  @RequierePermiso('stock.ajustar')
  @HttpCode(200)
  @Post('ajustes')
  ajustar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Body() dto: AjustarStockDto,
  ) {
    return this.ajustes.ajustar(negocioId, sesion.usuario.id, dto);
  }

  @RequierePermiso('stock.ajustar')
  @Get('presentaciones/:productoId')
  presentaciones(
    @EmpresaActual() negocioId: string,
    @Param('productoId', new ParseUUIDPipe({ errorHttpStatusCode: 404 }))
    productoId: string,
  ) {
    return this.ajustes.presentaciones(negocioId, productoId);
  }

  // El producto que se escaneó, con lo que hay en esa sucursal (HU-02-20).
  @RequierePermiso('stock.ajustar')
  @Get('por-codigo')
  porCodigo(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Query() dto: ProductoPorCodigoDto,
  ) {
    return this.ajustes.porCodigo(negocioId, sesion.usuario.id, dto);
  }

  // Varios productos con la misma operación y el mismo motivo: todos o ninguno.
  @RequierePermiso('stock.ajustar')
  @HttpCode(200)
  @Post('ajustes/varios')
  ajustarVarios(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Body() dto: AjustarVariosDto,
  ) {
    return this.ajustes.ajustarVarios(negocioId, sesion.usuario.id, dto);
  }
}
