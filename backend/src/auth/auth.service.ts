import {
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { compare, hash } from 'bcrypt';
import { Prisma } from '../generated/prisma/client.js';
import { PlanesService } from '../planes/planes.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { DosPasosService } from './dos-pasos.service.js';
import { LoginDto } from './dto/login.dto.js';
import { RegistroDto } from './dto/registro.dto.js';
import { empresaDeBaja } from './empresa.guard.js';
import { SesionesService } from './sesiones.service.js';
import { nuevoEnlace, VerificacionService } from './verificacion.service.js';

export const BCRYPT_ROUNDS = 12;
// También los usa el ingreso al panel de StockAI (HU-01-35).
export const MAX_INTENTOS = 5;
export const MINUTOS_BLOQUEO = 15;

// Se compara contra este hash cuando el correo no existe, para que la respuesta
// tarde lo mismo y no revele qué correos están registrados.
export const HASH_SENUELO = hash('sin-cuenta', BCRYPT_ROUNDS);

export function errorDeBloqueo(hasta?: Date) {
  const minutos = hasta
    ? Math.max(1, Math.ceil((hasta.getTime() - Date.now()) / 60_000))
    : MINUTOS_BLOQUEO;
  return new ForbiddenException(
    `Tu cuenta está bloqueada por varios intentos fallidos. Probá de nuevo en ${minutos} ${minutos === 1 ? 'minuto' : 'minutos'}.`,
  );
}

const errorDeCodigo = (codigo: string, message: string) =>
  new UnauthorizedException({
    statusCode: 401,
    error: 'Unauthorized',
    codigo,
    message,
  });

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sesiones: SesionesService,
    private readonly planes: PlanesService,
    private readonly verificacion: VerificacionService,
    private readonly dosPasos: DosPasosService,
  ) {}

  async registrar({ nombre, email, password, plan }: RegistroDto) {
    const planElegidoId = plan ? await this.planes.idPorCodigo(plan) : null;
    const passwordHash = await hash(password, BCRYPT_ROUNDS);

    const { token, datos } = nuevoEnlace(email);

    try {
      const usuario = await this.prisma.usuario.create({
        data: {
          nombre,
          email,
          passwordHash,
          planElegidoId,
          verificaciones: { create: datos },
        },
        select: { id: true, nombre: true, email: true, creadoEn: true },
      });
      // No espera al envío: si el correo falla, la cuenta ya existe y puede
      // pedir otro enlace.
      this.verificacion.enviarSinEsperar(email, token);
      return usuario;
    } catch (error) {
      // La unicidad la garantiza el índice de la base, así también quedan
      // cubiertos dos registros simultáneos con el mismo correo.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Ya existe una cuenta con ese correo');
      }
      throw error;
    }
  }

  async login({ email, password, codigo }: LoginDto, userAgent?: string) {
    const usuario = await this.prisma.usuario.findUnique({
      where: { email },
      include: { negocio: { select: { estado: true } } },
    });

    if (usuario?.bloqueadoHasta && usuario.bloqueadoHasta > new Date()) {
      throw errorDeBloqueo(usuario.bloqueadoHasta);
    }

    const coincide = await compare(
      password,
      usuario?.passwordHash ?? (await HASH_SENUELO),
    );
    if (!usuario || !coincide) {
      if (usuario) await this.registrarFallo(usuario.id);
      throw new UnauthorizedException('Correo o contraseña incorrectos');
    }

    if (!usuario.activo) {
      throw new ForbiddenException(
        'Tu cuenta está desactivada. Contactá al administrador.',
      );
    }
    // La suspendida sí ingresa, y ve el aviso (HU-01-36). La dada de baja, no (HU-01-33).
    if (usuario.negocio?.estado === 'BAJA') throw empresaDeBaja();

    if (usuario.dosPasosDesde) {
      // Todavía no se borran los intentos fallidos: si no, quien sabe la
      // contraseña podría probar códigos sin límite.
      if (!codigo?.trim()) {
        throw errorDeCodigo(
          'CODIGO_REQUERIDO',
          'Ingresá el código de verificación',
        );
      }
      if (!(await this.dosPasos.usarCodigo(usuario, codigo))) {
        await this.registrarFallo(usuario.id);
        throw errorDeCodigo(
          'CODIGO_INCORRECTO',
          'El código no es correcto o ya se usó',
        );
      }
    }

    // La condición se vuelve a evaluar en la base: si la cuenta se bloqueó por
    // intentos simultáneos mientras se comparaba la contraseña, no se ingresa.
    const ahora = new Date();
    const { count } = await this.prisma.usuario.updateMany({
      where: {
        id: usuario.id,
        OR: [{ bloqueadoHasta: null }, { bloqueadoHasta: { lte: ahora } }],
      },
      data: { intentosFallidos: 0, bloqueadoHasta: null, ultimoAcceso: ahora },
    });
    if (count === 0) throw errorDeBloqueo();

    return {
      token: await this.sesiones.crear(usuario.id, userAgent),
      usuario: {
        id: usuario.id,
        nombre: usuario.nombre,
        email: usuario.email,
        negocioId: usuario.negocioId,
        esCompartida: usuario.esCompartida,
        passwordInicial: usuario.passwordInicial,
        emailVerificado: usuario.emailVerificado,
      },
    };
  }

  // Contraseña o código incorrectos: suman para el mismo bloqueo.
  private async registrarFallo(id: string) {
    const { intentosFallidos } = await this.prisma.usuario.update({
      where: { id },
      data: { intentosFallidos: { increment: 1 } },
      select: { intentosFallidos: true },
    });
    if (intentosFallidos < MAX_INTENTOS) return;

    const bloqueadoHasta = new Date(Date.now() + MINUTOS_BLOQUEO * 60_000);
    await this.prisma.usuario.update({
      where: { id },
      data: { intentosFallidos: 0, bloqueadoHasta },
    });
    throw errorDeBloqueo(bloqueadoHasta);
  }
}
