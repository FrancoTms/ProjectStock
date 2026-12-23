import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { duracionEnMs } from '../auth/sesiones.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

// Marca del token: uno de una empresa no sirve en el panel y viceversa (cada
// uno busca su sesión en su propia tabla).
const TIPO = 'plataforma';
const INTERVALO_RENOVACION = 60_000;

export type SesionPlataformaActiva = NonNullable<
  Awaited<ReturnType<SesionesPlataformaService['validar']>>
>;

// Igual que las sesiones de las empresas: vencen por inactividad según
// JWT_EXPIRES_IN y se pueden cerrar desde el servidor.
@Injectable()
export class SesionesPlataformaService {
  private readonly duracion: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    config: ConfigService,
  ) {
    this.duracion = duracionEnMs(config.getOrThrow<string>('JWT_EXPIRES_IN'));
  }

  async crear(adminId: string) {
    const ahora = Date.now();
    await this.prisma.sesionPlataforma.deleteMany({
      where: { adminId, expiraEn: { lte: new Date(ahora) } },
    });
    const sesion = await this.prisma.sesionPlataforma.create({
      data: { adminId, expiraEn: new Date(ahora + this.duracion) },
    });
    return this.jwt.signAsync({ sid: sesion.id, tipo: TIPO });
  }

  async validar(token: string) {
    let datos: { sid?: string; tipo?: string };
    try {
      datos = await this.jwt.verifyAsync(token);
    } catch {
      return null;
    }
    if (datos.tipo !== TIPO || !datos.sid) return null;

    const sesion = await this.prisma.sesionPlataforma.findUnique({
      where: { id: datos.sid },
      select: {
        id: true,
        expiraEn: true,
        admin: {
          select: { id: true, nombre: true, email: true, activo: true },
        },
      },
    });
    const ahora = Date.now();
    if (!sesion?.admin.activo || sesion.expiraEn.getTime() <= ahora) {
      return null;
    }

    const nuevoVencimiento = ahora + this.duracion;
    if (nuevoVencimiento - sesion.expiraEn.getTime() >= INTERVALO_RENOVACION) {
      await this.prisma.sesionPlataforma.updateMany({
        where: { id: sesion.id },
        data: { expiraEn: new Date(nuevoVencimiento) },
      });
    }
    const { id, nombre, email } = sesion.admin;
    return { id: sesion.id, admin: { id, nombre, email } };
  }

  async cerrar(id: string) {
    await this.prisma.sesionPlataforma.deleteMany({ where: { id } });
  }
}
