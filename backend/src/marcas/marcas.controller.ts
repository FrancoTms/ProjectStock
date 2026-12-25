import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
} from '@nestjs/common';
import { EmpresaActual } from '../auth/empresa-actual.decorator.js';
import { SesionActual } from '../auth/sesion-actual.decorator.js';
import type { SesionActiva } from '../auth/sesiones.service.js';
import { RequierePermiso } from '../permisos/requiere-permiso.decorator.js';
import { EditarMarcaDto } from './dto/marca.dto.js';
import { MarcasService } from './marcas.service.js';

// Un id que no es UUID responde igual que uno que no existe.
const idMarca = new ParseUUIDPipe({ errorHttpStatusCode: 404 });

// Marcas de productos (HU-02-07). Se crean al guardar un producto: elegirMarca().
@RequierePermiso('productos.ver')
@Controller('marcas')
export class MarcasController {
  constructor(private readonly marcas: MarcasService) {}

  // También la usan el formulario y el listado de productos.
  @Get()
  listar(@EmpresaActual() negocioId: string) {
    return this.marcas.listar(negocioId);
  }

  @RequierePermiso('productos.editar')
  @Patch(':id')
  editar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id', idMarca) id: string,
    @Body() { nombre }: EditarMarcaDto,
  ) {
    return this.marcas.editar(negocioId, sesion.usuario.id, id, nombre);
  }

  @RequierePermiso('productos.editar')
  @HttpCode(204)
  @Delete(':id')
  eliminar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id', idMarca) id: string,
  ) {
    return this.marcas.eliminar(negocioId, sesion.usuario.id, id);
  }
}
