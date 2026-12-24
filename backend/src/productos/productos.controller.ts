import { Body, Controller, Post } from '@nestjs/common';
import { EmpresaActual } from '../auth/empresa-actual.decorator.js';
import { SesionActual } from '../auth/sesion-actual.decorator.js';
import type { SesionActiva } from '../auth/sesiones.service.js';
import { RequierePermiso } from '../permisos/requiere-permiso.decorator.js';
import { CrearProductoDto } from './dto/crear-producto.dto.js';
import { ProductosService } from './productos.service.js';

// Catálogo de productos de la empresa (MOD-02).
@RequierePermiso('productos.ver')
@Controller('productos')
export class ProductosController {
  constructor(private readonly productos: ProductosService) {}

  @RequierePermiso('productos.editar')
  @Post()
  crear(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Body() dto: CrearProductoDto,
  ) {
    return this.productos.crear(negocioId, sesion.usuario.id, dto);
  }
}
