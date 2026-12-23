import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PlataformaAuthController } from './plataforma-auth.controller.js';
import { PlataformaAuthService } from './plataforma-auth.service.js';
import { PlataformaGuard } from './plataforma.guard.js';
import { SesionesPlataformaService } from './sesiones-plataforma.service.js';

// Panel interno del equipo de StockAI, separado del de las empresas.
@Module({
  imports: [AuthModule],
  controllers: [PlataformaAuthController],
  providers: [
    PlataformaAuthService,
    SesionesPlataformaService,
    PlataformaGuard,
  ],
  exports: [SesionesPlataformaService, PlataformaGuard],
})
export class PlataformaModule {}
