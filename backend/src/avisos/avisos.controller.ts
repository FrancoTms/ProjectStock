import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Put,
  Query,
} from '@nestjs/common';
import { EmpresaActual } from '../auth/empresa-actual.decorator.js';
import { EnModoConsulta } from '../auth/en-modo-consulta.decorator.js';
import { NoRenuevaSesion } from '../auth/no-renueva-sesion.decorator.js';
import { SesionActual } from '../auth/sesion-actual.decorator.js';
import type { SesionActiva } from '../auth/sesiones.service.js';
import { AvisosService } from './avisos.service.js';
import { GuardarPreferenciaDto } from './dto/guardar-preferencia.dto.js';
import { ListarAvisosDto } from './dto/listar-avisos.dto.js';
import { PreferenciasAvisosService } from './preferencias-avisos.service.js';

// Un id que no es UUID responde igual que uno que no existe.
const idAviso = new ParseUUIDPipe({ errorHttpStatusCode: 404 });

// Centro de notificaciones (HU-01-29). Cada uno ve y marca solo los suyos.
@EnModoConsulta()
@Controller('avisos')
export class AvisosController {
  constructor(
    private readonly avisos: AvisosService,
    private readonly preferencias: PreferenciasAvisosService,
  ) {}

  @Get()
  listar(
    @EmpresaActual() negocioId: string,
    @SesionActual() { usuario }: SesionActiva,
    @Query() { antesDe }: ListarAvisosDto,
  ) {
    return this.avisos.listar(negocioId, usuario.id, antesDe);
  }

  // La campana lo consulta cada un minuto.
  @NoRenuevaSesion()
  @Get('sin-leer')
  async sinLeer(
    @EmpresaActual() negocioId: string,
    @SesionActual() { usuario }: SesionActiva,
  ) {
    return { cantidad: await this.avisos.sinLeer(negocioId, usuario.id) };
  }

  @Put('leidos')
  @HttpCode(204)
  leerTodos(
    @EmpresaActual() negocioId: string,
    @SesionActual() { usuario }: SesionActiva,
  ) {
    return this.avisos.leerTodos(negocioId, usuario.id);
  }

  // Qué avisos recibe y por qué canal (HU-01-30).
  @Get('preferencias')
  verPreferencias(
    @EmpresaActual() negocioId: string,
    @SesionActual() { usuario }: SesionActiva,
  ) {
    return this.preferencias.listar(negocioId, usuario.id);
  }

  @Put('preferencias/:tipo')
  @HttpCode(204)
  guardarPreferencia(
    @EmpresaActual() negocioId: string,
    @SesionActual() { usuario }: SesionActiva,
    @Param('tipo') tipo: string,
    @Body() dto: GuardarPreferenciaDto,
  ) {
    return this.preferencias.guardar(negocioId, usuario.id, tipo, dto);
  }

  @Put(':id/leido')
  @HttpCode(204)
  leer(
    @EmpresaActual() negocioId: string,
    @SesionActual() { usuario }: SesionActiva,
    @Param('id', idAviso) id: string,
  ) {
    return this.avisos.leer(negocioId, usuario.id, id);
  }
}
