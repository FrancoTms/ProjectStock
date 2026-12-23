import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { CorreoModule } from '../correo/correo.module.js';
import { PermisosGuard } from '../permisos/permisos.guard.js';
import { PermisosModule } from '../permisos/permisos.module.js';
import { PlanesModule } from '../planes/planes.module.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { CambioPasswordGuard } from './cambio-password.guard.js';
import { DosPasosController } from './dos-pasos.controller.js';
import { DosPasosService } from './dos-pasos.service.js';
import { EmpresaGuard } from './empresa.guard.js';
import { RecuperacionService } from './recuperacion.service.js';
import { SesionGuard } from './sesion.guard.js';
import { SesionesService } from './sesiones.service.js';
import { VerificacionService } from './verificacion.service.js';

@Module({
  imports: [
    CorreoModule,
    PlanesModule,
    PermisosModule,
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('JWT_SECRET'),
        signOptions: { algorithm: 'HS256' },
        verifyOptions: { algorithms: ['HS256'] },
      }),
    }),
  ],
  controllers: [AuthController, DosPasosController],
  providers: [
    AuthService,
    SesionesService,
    RecuperacionService,
    VerificacionService,
    DosPasosService,
    // En este orden: la contraseña pendiente, la empresa y el rol salen de la sesión.
    { provide: APP_GUARD, useClass: SesionGuard },
    { provide: APP_GUARD, useClass: CambioPasswordGuard },
    { provide: APP_GUARD, useClass: EmpresaGuard },
    { provide: APP_GUARD, useClass: PermisosGuard },
  ],
  // El panel de StockAI firma sus propias sesiones con la misma clave. Quien
  // acepta una invitación entra sin pasar por el login (HU-01-11). Al cambiar el
  // correo desde el perfil hay que verificar el nuevo (HU-01-14).
  exports: [JwtModule, SesionesService, VerificacionService],
})
export class AuthModule {}
