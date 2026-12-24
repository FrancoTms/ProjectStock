import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { compare } from 'bcrypt';
import { randomBytes } from 'node:crypto';
import { generateSecret, generateURI, verify } from 'otplib';
import { avisarSeguridad } from '../avisos/publicar-aviso.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { crearCifrador } from './cifrado.js';

const CANTIDAD_CODIGOS = 10;
const LARGO_CODIGO = 10;
// 32 caracteres, sin los que se confunden al copiarlos a mano (I, O, 0 y 1).
const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
// Se acepta también el código anterior y el siguiente, por si el reloj del
// celular está corrido.
const TOLERANCIA_SEGUNDOS = 30;

// "ABCDE-FGHJK"
const crearCodigo = () => {
  const codigo = Array.from(
    randomBytes(LARGO_CODIGO),
    (byte) => ALFABETO[byte % ALFABETO.length],
  ).join('');
  return `${codigo.slice(0, 5)}-${codigo.slice(5)}`;
};

// Se puede escribir con espacios, sin el guion o en minúsculas.
const normalizar = (codigo: string) =>
  codigo.replace(/[\s-]/g, '').toUpperCase();

const yaActiva = () =>
  new ConflictException('La verificación en dos pasos ya está activa');

type ConDosPasos = {
  id: string;
  dosPasosSecreto: string | null;
  dosPasosUltimo: number | null;
};

@Injectable()
export class DosPasosService {
  private readonly cifrador: ReturnType<typeof crearCifrador>;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService,
  ) {
    const clave = config.get<string>('DOS_PASOS_CLAVE');
    if (!clave && config.get<string>('NODE_ENV') === 'production') {
      throw new Error(
        'Falta configurar DOS_PASOS_CLAVE para la verificación en dos pasos',
      );
    }
    this.cifrador = crearCifrador(
      clave || config.getOrThrow<string>('JWT_SECRET'),
    );
  }

  async estado(usuarioId: string) {
    const { dosPasosDesde, _count } =
      await this.prisma.usuario.findUniqueOrThrow({
        where: { id: usuarioId },
        select: {
          dosPasosDesde: true,
          _count: { select: { codigosRecuperacion: true } },
        },
      });
    return {
      activadaEn: dosPasosDesde,
      codigosRestantes: _count.codigosRecuperacion,
    };
  }

  // Genera el secreto que se escanea. No cambia el ingreso hasta confirmarlo.
  async iniciar(usuario: { id: string; email: string; esCompartida: boolean }) {
    // La usan varias personas: quedaría atada al celular de una sola.
    if (usuario.esCompartida) {
      throw new ForbiddenException(
        'La cuenta compartida no puede usar la verificación en dos pasos',
      );
    }
    const secreto = generateSecret();
    const { count } = await this.prisma.usuario.updateMany({
      where: { id: usuario.id, dosPasosDesde: null },
      data: { dosPasosSecreto: this.cifrador.cifrar(secreto) },
    });
    if (count === 0) throw yaActiva();
    return {
      secreto,
      uri: generateURI({
        issuer: 'StockAI',
        label: usuario.email,
        secret: secreto,
      }),
    };
  }

  async confirmar(usuarioId: string, codigo: string) {
    const { dosPasosSecreto, dosPasosDesde } =
      await this.prisma.usuario.findUniqueOrThrow({
        where: { id: usuarioId },
        select: { dosPasosSecreto: true, dosPasosDesde: true },
      });
    if (dosPasosDesde) throw yaActiva();
    if (!dosPasosSecreto) {
      throw new BadRequestException('Primero escaneá el código QR');
    }
    const paso = await this.pasoDe(dosPasosSecreto, normalizar(codigo));
    // 400 y no 401: un 401 hace que el front cierre la sesión.
    if (paso === null) {
      throw new BadRequestException('El código no es correcto');
    }

    const codigos = Array.from({ length: CANTIDAD_CODIGOS }, crearCodigo);
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.usuario.updateMany({
        // Con el mismo secreto que se comprobó: pudo cambiar en otra pestaña.
        where: { id: usuarioId, dosPasosDesde: null, dosPasosSecreto },
        data: { dosPasosDesde: new Date(), dosPasosUltimo: paso },
      });
      if (count === 0) {
        throw new ConflictException(
          'La activación cambió en otra pestaña. Empezá de nuevo.',
        );
      }
      await tx.codigoRecuperacion.createMany({
        data: codigos.map((valor) => ({
          usuarioId,
          codigoHash: this.cifrador.hash(normalizar(valor)),
        })),
      });
      await avisarSeguridad(tx, usuarioId, {
        titulo: 'Activaste la verificación en dos pasos',
        mensaje:
          'Al iniciar sesión se va a pedir un código de tu celular. Si no fuiste vos, cambiá tu contraseña y avisale a un administrador.',
      });
    });
    // Es la única vez que se muestran.
    return { codigosRecuperacion: codigos };
  }

  async desactivar(usuarioId: string, password: string) {
    const { passwordHash } = await this.prisma.usuario.findUniqueOrThrow({
      where: { id: usuarioId },
      select: { passwordHash: true },
    });
    if (!(await compare(password, passwordHash))) {
      throw new BadRequestException('La contraseña actual no es correcta');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.usuario.update({
        where: { id: usuarioId },
        data: {
          dosPasosSecreto: null,
          dosPasosDesde: null,
          dosPasosUltimo: null,
        },
      });
      await tx.codigoRecuperacion.deleteMany({ where: { usuarioId } });
      await avisarSeguridad(tx, usuarioId, {
        titulo: 'Desactivaste la verificación en dos pasos',
        mensaje:
          'Para iniciar sesión ahora alcanza con tu contraseña. Si no fuiste vos, cambiala y volvé a activar la verificación.',
      });
    });
  }

  // Segundo paso del ingreso. Cada código sirve una sola vez, también si llegan
  // dos pedidos a la vez: lo decide la condición que se evalúa en la base.
  async usarCodigo(usuario: ConDosPasos, ingresado: string) {
    const codigo = normalizar(ingresado);
    const paso =
      usuario.dosPasosSecreto &&
      (await this.pasoDe(usuario.dosPasosSecreto, codigo));
    if (typeof paso === 'number') {
      const { count } = await this.prisma.usuario.updateMany({
        where: {
          id: usuario.id,
          OR: [{ dosPasosUltimo: null }, { dosPasosUltimo: { lt: paso } }],
        },
        data: { dosPasosUltimo: paso },
      });
      return count === 1;
    }
    const { count } = await this.prisma.codigoRecuperacion.deleteMany({
      where: { usuarioId: usuario.id, codigoHash: this.cifrador.hash(codigo) },
    });
    return count === 1;
  }

  // Intervalo de 30 segundos al que corresponde el código; null si no es válido.
  private async pasoDe(secretoCifrado: string, codigo: string) {
    if (!/^\d{6}$/.test(codigo)) return null;
    const resultado = await verify({
      secret: this.cifrador.descifrar(secretoCifrado),
      token: codigo,
      epochTolerance: TOLERANCIA_SEGUNDOS,
    });
    return resultado.valid && 'timeStep' in resultado
      ? resultado.timeStep
      : null;
  }
}
