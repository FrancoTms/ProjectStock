import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { EmpresaActual } from '../auth/empresa-actual.decorator.js';
import { SesionActual } from '../auth/sesion-actual.decorator.js';
import type { SesionActiva } from '../auth/sesiones.service.js';
import { RequierePermiso } from '../permisos/requiere-permiso.decorator.js';
import { RequiereFuncion } from '../planes/requiere-funcion.decorator.js';
import { AsignarRolDto } from './dto/asignar-rol.dto.js';
import { AsignarSucursalesDto } from './dto/asignar-sucursales.dto.js';
import { CambiarEstadoDto } from './dto/cambiar-estado.dto.js';
import { CambiarPasswordUsuarioDto } from './dto/cambiar-password-usuario.dto.js';
import { CrearUsuarioDto } from './dto/crear-usuario.dto.js';
import { EditarUsuarioDto } from './dto/editar-usuario.dto.js';
import { TransferirTitularidadDto } from './dto/transferir-titularidad.dto.js';
import { TitularidadService } from './titularidad.service.js';
import { UsuariosService } from './usuarios.service.js';

// Un id que no es UUID responde igual que uno que no existe.
const idUsuario = new ParseUUIDPipe({ errorHttpStatusCode: 404 });

@Controller('usuarios')
export class UsuariosController {
  constructor(
    private readonly usuarios: UsuariosService,
    private readonly titularidad: TitularidadService,
  ) {}

  @RequierePermiso('usuarios.ver')
  @Get()
  listar(@EmpresaActual() negocioId: string) {
    return this.usuarios.listar(negocioId);
  }

  @RequierePermiso('usuarios.gestionar')
  @Post()
  crear(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Body() dto: CrearUsuarioDto,
  ) {
    return this.usuarios.crear(negocioId, sesion.usuario.id, dto);
  }

  @RequierePermiso('usuarios.gestionar')
  @Patch(':id')
  editar(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id', idUsuario) id: string,
    @Body() dto: EditarUsuarioDto,
  ) {
    return this.usuarios.editar(negocioId, sesion.usuario.id, id, dto);
  }

  @RequierePermiso('usuarios.gestionar')
  @Patch(':id/password')
  @HttpCode(204)
  async cambiarPassword(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id', idUsuario) id: string,
    @Body() { password }: CambiarPasswordUsuarioDto,
  ) {
    await this.usuarios.cambiarPassword(
      negocioId,
      sesion.usuario.id,
      id,
      password,
    );
  }

  @RequierePermiso('usuarios.gestionar')
  @Patch(':id/estado')
  cambiarEstado(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id', idUsuario) id: string,
    @Body() { activo }: CambiarEstadoDto,
  ) {
    return this.usuarios.cambiarEstado(
      negocioId,
      sesion.usuario.id,
      id,
      activo,
    );
  }

  @RequierePermiso('usuarios.gestionar')
  @Patch(':id/rol')
  asignarRol(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id', idUsuario) id: string,
    @Body() { rolId }: AsignarRolDto,
  ) {
    return this.usuarios.asignarRol(negocioId, sesion.usuario.id, id, rolId);
  }

  @RequierePermiso('usuarios.gestionar')
  @Put(':id/sucursales')
  asignarSucursales(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id', idUsuario) id: string,
    @Body() { sucursalIds }: AsignarSucursalesDto,
  ) {
    return this.usuarios.asignarSucursales(
      negocioId,
      sesion.usuario.id,
      id,
      sucursalIds,
    );
  }

  // Le pasa la empresa a otro usuario (HU-01-32). Solo el Dueño: lo controla el
  // servicio. Hacen falta cuentas propias, así que depende del plan.
  @RequierePermiso('usuarios.gestionar')
  @RequiereFuncion('CUENTAS_INDIVIDUALES')
  @Post(':id/titularidad')
  @HttpCode(204)
  transferirTitularidad(
    @EmpresaActual() negocioId: string,
    @SesionActual() sesion: SesionActiva,
    @Param('id', idUsuario) id: string,
    @Body() { password }: TransferirTitularidadDto,
  ) {
    return this.titularidad.transferir(
      negocioId,
      sesion.usuario.id,
      id,
      password,
    );
  }
}
