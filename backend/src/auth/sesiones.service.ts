import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { reversibleHasta } from '../empresas/baja/plazo.js';
import { enModoConsulta } from '../planes/vencimiento.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { describirDispositivo } from './dispositivo.js';

const UNIDADES = { m: 60_000, h: 3_600_000, d: 86_400_000 };

// Para no escribir en la base en cada request, el vencimiento y la última
// actividad se actualizan como mucho una vez por minuto.
const INTERVALO_RENOVACION = 60_000;

export function duracionEnMs(valor: string) {
  const [, cantidad, unidad] = /^([1-9]\d*)([mhd])$/.exec(valor) ?? [];
  if (!cantidad) {
    throw new Error(
      `JWT_EXPIRES_IN inválido: "${valor}". Usá minutos, horas o días (30m, 8h, 7d)`,
    );
  }
  return Number(cantidad) * UNIDADES[unidad as keyof typeof UNIDADES];
}

export type SesionActiva = NonNullable<
  Awaited<ReturnType<SesionesService['validar']>>
>;

@Injectable()
export class SesionesService {
  private readonly duracion: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    config: ConfigService,
  ) {
    this.duracion = duracionEnMs(config.getOrThrow<string>('JWT_EXPIRES_IN'));
  }

  async crear(usuarioId: string, userAgent?: string) {
    const ahora = Date.now();
    await this.prisma.sesion.deleteMany({
      where: { usuarioId, expiraEn: { lte: new Date(ahora) } },
    });
    const sesion = await this.prisma.sesion.create({
      data: {
        usuarioId,
        dispositivo: describirDispositivo(userAgent),
        expiraEn: new Date(ahora + this.duracion),
      },
    });
    // El vencimiento lo controla la fila de la sesión, no el token.
    return this.jwt.signAsync({ sid: sesion.id });
  }

  // renovar false: el pedido lo hizo la pantalla sola y no cuenta como actividad.
  async validar(token: string, { renovar = true } = {}) {
    let sid: string;
    try {
      ({ sid } = await this.jwt.verifyAsync<{ sid: string }>(token));
    } catch {
      return null;
    }

    const sesion = await this.prisma.sesion.findUnique({
      where: { id: sid },
      select: {
        id: true,
        expiraEn: true,
        usuario: {
          select: {
            id: true,
            nombre: true,
            email: true,
            negocioId: true,
            activo: true,
            esCompartida: true,
            passwordInicial: true,
            emailVerificado: true,
            negocio: {
              select: {
                estado: true,
                bajaEn: true,
                zonaHoraria: true,
                suscripcion: { select: { venceEn: true } },
              },
            },
          },
        },
      },
    });
    const ahora = Date.now();
    if (!sesion?.usuario.activo || sesion.expiraEn.getTime() <= ahora) {
      return null;
    }

    const nuevoVencimiento = ahora + this.duracion;
    if (
      renovar &&
      nuevoVencimiento - sesion.expiraEn.getTime() >= INTERVALO_RENOVACION
    ) {
      // updateMany no falla si la sesión se cerró en el medio.
      await this.prisma.sesion.updateMany({
        where: { id: sesion.id },
        data: {
          expiraEn: new Date(nuevoVencimiento),
          ultimaActividad: new Date(ahora),
        },
      });
    }

    const {
      id,
      nombre,
      email,
      negocioId,
      esCompartida,
      passwordInicial,
      emailVerificado,
      negocio,
    } = sesion.usuario;
    return {
      id: sesion.id,
      usuario: {
        id,
        nombre,
        email,
        negocioId,
        esCompartida,
        passwordInicial,
        emailVerificado,
        // Se lee en cada pedido: una suspensión rige de inmediato (HU-01-36).
        estadoEmpresa: negocio?.estado ?? null,
        // Hasta qué día se puede revertir la baja (HU-01-33). null = no está de baja.
        bajaReversibleHasta:
          negocio?.bajaEn &&
          reversibleHasta(negocio.bajaEn, negocio.zonaHoraria),
        // Igual con el plan vencido: al registrar el pago vuelve a operar en el
        // siguiente pedido (HU-01-43).
        soloConsulta:
          !!negocio &&
          enModoConsulta(negocio.suscripcion?.venceEn, negocio.zonaHoraria),
      },
    };
  }

  async cerrar(id: string) {
    await this.prisma.sesion.deleteMany({ where: { id } });
  }

  // Dónde está abierta la cuenta (HU-01-15). La actual va primero.
  async listar({ id: actualId, usuario }: SesionActiva) {
    const sesiones = await this.prisma.sesion.findMany({
      where: { usuarioId: usuario.id, expiraEn: { gt: new Date() } },
      select: {
        id: true,
        dispositivo: true,
        creadoEn: true,
        ultimaActividad: true,
      },
      orderBy: { ultimaActividad: 'desc' },
    });
    return sesiones
      .map((sesion) => ({ ...sesion, esActual: sesion.id === actualId }))
      .sort((a, b) => Number(b.esActual) - Number(a.esActual));
  }

  // Solo las propias: la de otra cuenta responde igual que una que no existe.
  async cerrarPropia({ usuario }: SesionActiva, id: string) {
    const { count } = await this.prisma.sesion.deleteMany({
      where: { id, usuarioId: usuario.id },
    });
    if (count === 0) throw new NotFoundException('Esa sesión ya está cerrada');
  }

  async cerrarLasDemas({ id, usuario }: SesionActiva) {
    await this.prisma.sesion.deleteMany({
      where: { usuarioId: usuario.id, id: { not: id } },
    });
  }
}
