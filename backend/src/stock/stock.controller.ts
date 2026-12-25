import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { EmpresaActual } from '../auth/empresa-actual.decorator.js';
import { SesionActual } from '../auth/sesion-actual.decorator.js';
import type { SesionActiva } from '../auth/sesiones.service.js';
import { RequierePermiso } from '../permisos/requiere-permiso.decorator.js';
import { FiltrosDeListadoDto } from '../productos/dto/filtros-de-listado.dto.js';
import { AjusteStockService } from './ajuste-stock.service.js';
import { CargaInicialService } from './carga-inicial.service.js';
import { ConsultaStockService } from './consulta-stock.service.js';
import {
  AjustarStockDto,
  AjustarVariosDto,
  ProductoPorCodigoDto,
} from './dto/ajustar-stock.dto.js';
import {
  CargarStockInicialDto,
  ListarCargaInicialDto,
} from './dto/carga-inicial.dto.js';
import { ConsultarStockDto } from './dto/consultar-stock.dto.js';
import { DefinirLimitesDto } from './dto/definir-limites.dto.js';
import { LimitesStockService } from './limites-stock.service.js';

@RequierePermiso('stock.ver')
@Controller('stock')
export class StockController {
  constructor(
    private readonly consulta: ConsultaStockService,
    private readonly limites: LimitesStockService,
    private readonly inicial: CargaInicialService,
    private readonly ajustes: AjusteStockService,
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

  // El producto que se escaneó, con lo que hay en esa sucursal (HU-02-20). También
  // les sirve a las transferencias y a los recuentos.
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
