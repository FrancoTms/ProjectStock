import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { CorreoModule } from '../correo/correo.module.js';
import { PlanesModule } from '../planes/planes.module.js';
import { AltaEmpresasService } from './empresas/alta-empresas.service.js';
import { EmpresasPlataformaController } from './empresas/empresas-plataforma.controller.js';
import { EmpresasPlataformaService } from './empresas/empresas-plataforma.service.js';
import { PlanesPlataformaController } from './planes/planes-plataforma.controller.js';
import { PlanesPlataformaService } from './planes/planes-plataforma.service.js';
import { PlataformaAuthController } from './plataforma-auth.controller.js';
import { PlataformaAuthService } from './plataforma-auth.service.js';
import { PlataformaGuard } from './plataforma.guard.js';
import { SesionesPlataformaService } from './sesiones-plataforma.service.js';

// Panel interno del equipo de StockAI, separado del de las empresas.
@Module({
  imports: [AuthModule, CorreoModule, PlanesModule],
  controllers: [
    PlataformaAuthController,
    EmpresasPlataformaController,
    PlanesPlataformaController,
  ],
  providers: [
    PlataformaAuthService,
    EmpresasPlataformaService,
    AltaEmpresasService,
    PlanesPlataformaService,
    SesionesPlataformaService,
    PlataformaGuard,
  ],
  exports: [SesionesPlataformaService, PlataformaGuard],
})
export class PlataformaModule {}
