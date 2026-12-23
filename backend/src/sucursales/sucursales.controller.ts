import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { EmpresaActual } from '../auth/empresa-actual.decorator.js';
import { RequierePermiso } from '../permisos/requiere-permiso.decorator.js';
import {
  CrearSucursalDto,
  EditarSucursalDto,
} from './dto/crear-sucursal.dto.js';
import { SucursalesService } from './sucursales.service.js';

// Un id que no es UUID responde igual que uno que no existe.
const idSucursal = new ParseUUIDPipe({ errorHttpStatusCode: 404 });

// Gestión de sucursales (HU-01-20).
@Controller('sucursales')
export class SucursalesController {
  constructor(private readonly sucursales: SucursalesService) {}

  @RequierePermiso('sucursales.gestionar')
  @Get()
  listar(@EmpresaActual() negocioId: string) {
    return this.sucursales.listar(negocioId);
  }

  @RequierePermiso('sucursales.gestionar')
  @Post()
  crear(@EmpresaActual() negocioId: string, @Body() dto: CrearSucursalDto) {
    return this.sucursales.crear(negocioId, dto);
  }

  @RequierePermiso('sucursales.gestionar')
  @Patch(':id')
  editar(
    @EmpresaActual() negocioId: string,
    @Param('id', idSucursal) id: string,
    @Body() dto: EditarSucursalDto,
  ) {
    return this.sucursales.editar(negocioId, id, dto);
  }
}
