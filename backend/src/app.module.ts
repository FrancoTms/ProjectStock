import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AuditoriaModule } from './auditoria/auditoria.module.js';
import { AvisosModule } from './avisos/avisos.module.js';
import { AuthModule } from './auth/auth.module.js';
import { BuscadorModule } from './buscador/buscador.module.js';
import { CategoriasModule } from './categorias/categorias.module.js';
import { EmpresasModule } from './empresas/empresas.module.js';
import { InvitacionesModule } from './invitaciones/invitaciones.module.js';
import { MarcasModule } from './marcas/marcas.module.js';
import { PerfilModule } from './perfil/perfil.module.js';
import { PlanesModule } from './planes/planes.module.js';
import { PlataformaModule } from './plataforma/plataforma.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { ProductosModule } from './productos/productos.module.js';
import { StockModule } from './stock/stock.module.js';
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
    InvitacionesModule,
    SucursalesModule,
    ProductosModule,
    CategoriasModule,
    MarcasModule,
    StockModule,
    AvisosModule,
    BuscadorModule,
    AuditoriaModule,
    PlataformaModule,
  ],
  controllers: [AppController],
})
export class AppModule {}
