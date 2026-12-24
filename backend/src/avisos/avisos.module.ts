import { Module } from '@nestjs/common';
import { CorreoModule } from '../correo/correo.module.js';
import { PermisosModule } from '../permisos/permisos.module.js';
import { SucursalesModule } from '../sucursales/sucursales.module.js';
import { AvisosController } from './avisos.controller.js';
import { AvisosService } from './avisos.service.js';
import { EnvioAvisosService } from './envio-avisos.service.js';
import { PreferenciasAvisosService } from './preferencias-avisos.service.js';

@Module({
  imports: [CorreoModule, PermisosModule, SucursalesModule],
  controllers: [AvisosController],
  providers: [AvisosService, PreferenciasAvisosService, EnvioAvisosService],
})
export class AvisosModule {}
