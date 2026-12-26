import { Module } from '@nestjs/common';
import { PermisosModule } from '../permisos/permisos.module.js';
import { BuscadorController } from './buscador.controller.js';
import { BuscadorService } from './buscador.service.js';

@Module({
  imports: [PermisosModule],
  controllers: [BuscadorController],
  providers: [BuscadorService],
})
export class BuscadorModule {}
