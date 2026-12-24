import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { EmpresaActual } from '../auth/empresa-actual.decorator.js';
import { SesionActual } from '../auth/sesion-actual.decorator.js';
import type { SesionActiva } from '../auth/sesiones.service.js';
import { RequierePermiso } from '../permisos/requiere-permiso.decorator.js';
import { CategoriasService } from './categorias.service.js';
import {
  CrearCategoriaDto,
  EditarCategoriaDto,
  MoverProductosDto,
} from './dto/categoria.dto.js';

// Un id que no es UUID responde igual que uno que no existe.
const idCategoria = new ParseUUIDPipe({ errorHttpStatusCode: 404 });

// Categorías y subcategorías de productos (HU-02-06).
@RequierePermiso('productos.ver')
@Controller('categorias')
export class CategoriasController {
  constructor(private readonly categorias: CategoriasService) {}

  // También la usan el alta y el listado de productos.
  @Get()
  listar(@EmpresaActual() negocioId: string) {
    return this.categorias.listar(negocioId);
  }

  @RequierePermiso('categorias.gestionar')
  @Post()
  crear(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Body() dto: CrearCategoriaDto,
  ) {
    return this.categorias.crear(negocioId, sesion.usuario.id, dto);
  }

  @RequierePermiso('categorias.gestionar')
  @Patch(':id')
  editar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id', idCategoria) id: string,
    @Body() dto: EditarCategoriaDto,
  ) {
    return this.categorias.editar(negocioId, sesion.usuario.id, id, dto);
  }

  @RequierePermiso('categorias.gestionar')
  @HttpCode(200)
  @Post(':id/mover-productos')
  moverProductos(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id', idCategoria) id: string,
    @Body() { destinoId }: MoverProductosDto,
  ) {
    return this.categorias.moverProductos(
      negocioId,
      sesion.usuario.id,
      id,
      destinoId,
    );
  }

  @RequierePermiso('categorias.gestionar')
  @HttpCode(204)
  @Delete(':id')
  eliminar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id', idCategoria) id: string,
  ) {
    return this.categorias.eliminar(negocioId, sesion.usuario.id, id);
  }
}
