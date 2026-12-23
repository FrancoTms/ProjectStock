import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { CorreoModule } from '../correo/correo.module.js';
import { PermisosModule } from '../permisos/permisos.module.js';
import { PlanesModule } from '../planes/planes.module.js';
import { UsuariosModule } from '../usuarios/usuarios.module.js';
import { AceptacionController } from './aceptacion.controller.js';
import { AceptacionService } from './aceptacion.service.js';
import { InvitacionesController } from './invitaciones.controller.js';
import { InvitacionesService } from './invitaciones.service.js';

@Module({
  imports: [
    AuthModule,
    CorreoModule,
    PermisosModule,
    PlanesModule,
    UsuariosModule,
  ],
  controllers: [InvitacionesController, AceptacionController],
  providers: [InvitacionesService, AceptacionService],
})
export class InvitacionesModule {}
