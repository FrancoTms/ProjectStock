import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { CorreoModule } from '../correo/correo.module.js';
import { PlanesModule } from '../planes/planes.module.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { RecuperacionService } from './recuperacion.service.js';
import { SesionGuard } from './sesion.guard.js';
import { SesionesService } from './sesiones.service.js';

@Module({
  imports: [
    CorreoModule,
    PlanesModule,
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('JWT_SECRET'),
        signOptions: { algorithm: 'HS256' },
        verifyOptions: { algorithms: ['HS256'] },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    SesionesService,
    RecuperacionService,
    { provide: APP_GUARD, useClass: SesionGuard },
  ],
})
export class AuthModule {}
