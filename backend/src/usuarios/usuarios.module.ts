import { Module } from '@nestjs/common';
import { PermisosModule } from '../permisos/permisos.module.js';
import { PlanesModule } from '../planes/planes.module.js';
import { UsuariosController } from './usuarios.controller.js';
import { UsuariosService } from './usuarios.service.js';

@Module({
  imports: [PermisosModule, PlanesModule],
  controllers: [UsuariosController],
  providers: [UsuariosService],
  exports: [UsuariosService],
})
export class UsuariosModule {}
