import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { EmpresaActual } from '../auth/empresa-actual.decorator.js';
import { EnModoConsulta } from '../auth/en-modo-consulta.decorator.js';
import { SesionActual } from '../auth/sesion-actual.decorator.js';
import type { SesionActiva } from '../auth/sesiones.service.js';
import { RequierePermiso } from '../permisos/requiere-permiso.decorator.js';
import {
  CrearSucursalDto,
  EditarSucursalDto,
} from './dto/crear-sucursal.dto.js';
import { CambiarEstadoSucursalDto } from './dto/cambiar-estado-sucursal.dto.js';
import { ElegirSucursalDto } from './dto/elegir-sucursal.dto.js';
import { AccesoSucursalesService } from './acceso-sucursales.service.js';
import { SucursalesService } from './sucursales.service.js';

// Un id que no es UUID responde igual que uno que no existe.
const idSucursal = new ParseUUIDPipe({ errorHttpStatusCode: 404 });

// Gestión de sucursales (HU-01-20, HU-01-21).
@Controller('sucursales')
export class SucursalesController {
  constructor(
    private readonly sucursales: SucursalesService,
    private readonly acceso: AccesoSucursalesService,
  ) {}

  // Las sucursales en las que trabaja el usuario de la sesión.
  @Get('mias')
  mias(@SesionActual() sesion: SesionActiva) {
    return this.acceso.disponibles(sesion.usuario.id);
  }

  // Selector de la barra superior (HU-01-23).
  @Get('activa')
  activa(@SesionActual() sesion: SesionActiva) {
    return this.acceso.activa(sesion.usuario.id);
  }

  // Con el plan vencido también: solo cambia qué se consulta.
  @EnModoConsulta()
  @Put('activa')
  elegir(
    @SesionActual() sesion: SesionActiva,
    @Body() { sucursalId }: ElegirSucursalDto,
  ) {
    return this.acceso.elegir(sesion.usuario.id, sucursalId);
  }

  @RequierePermiso('sucursales.gestionar')
  @Get()
  listar(@EmpresaActual() negocioId: string) {
    return this.sucursales.listar(negocioId);
  }

  @RequierePermiso('sucursales.gestionar')
  @Post()
  crear(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Body() dto: CrearSucursalDto,
  ) {
    return this.sucursales.crear(negocioId, sesion.usuario.id, dto);
  }

  @RequierePermiso('sucursales.gestionar')
  @Patch(':id')
  editar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id', idSucursal) id: string,
    @Body() dto: EditarSucursalDto,
  ) {
    return this.sucursales.editar(negocioId, sesion.usuario.id, id, dto);
  }

  @RequierePermiso('sucursales.gestionar')
  @Patch(':id/estado')
  cambiarEstado(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id', idSucursal) id: string,
    @Body() { activa }: CambiarEstadoSucursalDto,
  ) {
    return this.sucursales.cambiarEstado(
      negocioId,
      sesion.usuario.id,
      id,
      activa,
    );
  }

  @RequierePermiso('sucursales.gestionar')
  @Put(':id/principal')
  hacerPrincipal(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id', idSucursal) id: string,
  ) {
    return this.sucursales.hacerPrincipal(negocioId, sesion.usuario.id, id);
  }
}
