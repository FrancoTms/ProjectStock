import { Module } from '@nestjs/common';
import { CorreoModule } from '../correo/correo.module.js';
import { PermisosModule } from '../permisos/permisos.module.js';
import { PlanesModule } from '../planes/planes.module.js';
import { UsuariosModule } from '../usuarios/usuarios.module.js';
import { InvitacionesController } from './invitaciones.controller.js';
import { InvitacionesService } from './invitaciones.service.js';

@Module({
  imports: [CorreoModule, PermisosModule, PlanesModule, UsuariosModule],
  controllers: [InvitacionesController],
  providers: [InvitacionesService],
})
export class InvitacionesModule {}
