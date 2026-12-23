import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AuthModule } from './auth/auth.module.js';
import { EmpresasModule } from './empresas/empresas.module.js';
import { PerfilModule } from './perfil/perfil.module.js';
import { PlanesModule } from './planes/planes.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { SucursalesModule } from './sucursales/sucursales.module.js';
import { UsuariosModule } from './usuarios/usuarios.module.js';
import { ConfigModule } from '@nestjs/config';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    AuthModule,
    PerfilModule,
    PlanesModule,
    EmpresasModule,
    UsuariosModule,
    SucursalesModule,
  ],
  controllers: [AppController],
})
export class AppModule {}
