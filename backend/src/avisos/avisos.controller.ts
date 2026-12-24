import {
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Put,
  Query,
} from '@nestjs/common';
import { EmpresaActual } from '../auth/empresa-actual.decorator.js';
import { NoRenuevaSesion } from '../auth/no-renueva-sesion.decorator.js';
import { SesionActual } from '../auth/sesion-actual.decorator.js';
import type { SesionActiva } from '../auth/sesiones.service.js';
import { AvisosService } from './avisos.service.js';
import { ListarAvisosDto } from './dto/listar-avisos.dto.js';

// Un id que no es UUID responde igual que uno que no existe.
const idAviso = new ParseUUIDPipe({ errorHttpStatusCode: 404 });

// Centro de notificaciones (HU-01-29). Cada uno ve y marca solo los suyos.
@Controller('avisos')
export class AvisosController {
  constructor(private readonly avisos: AvisosService) {}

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
