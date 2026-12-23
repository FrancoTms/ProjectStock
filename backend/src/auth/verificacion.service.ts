import {
  ConflictException,
  GoneException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CorreoService } from '../correo/correo.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { crearToken, hashToken } from './token-enlace.js';

const HORAS_VALIDEZ = 24;
// Límites de envío por cuenta: el del registro también cuenta.
const MAX_POR_DIA = 5;
const SEGUNDOS_ENTRE_ENVIOS = 60;

// Los datos de la fila y el token que va en el correo.
export const nuevoEnlace = (email: string) => {
  const { token, tokenHash } = crearToken();
  const expiraEn = new Date(Date.now() + HORAS_VALIDEZ * 3_600_000);
  return { token, datos: { email, tokenHash, expiraEn } };
};

const demasiadosEnvios = (message: string) =>
  new HttpException(
    {
      statusCode: 429,
      error: 'Too Many Requests',
      codigo: 'LIMITE_REENVIOS',
      message,
    },
    HttpStatus.TOO_MANY_REQUESTS,
  );

// Verificación del correo de la cuenta (HU-01-14).
@Injectable()
export class VerificacionService {
  private readonly logger = new Logger(VerificacionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly correo: CorreoService,
    private readonly config: ConfigService,
  ) {}

  // Abrir dos veces el mismo enlace no es un error: la fila no se borra.
  async verificar(token: string) {
    const enlace = await this.prisma.verificacionCorreo.findUnique({
      where: { tokenHash: hashToken(token) },
      select: { usuarioId: true, email: true, expiraEn: true },
    });
    if (!enlace || enlace.expiraEn <= new Date()) throw this.errorEnlace();

    const { count } = await this.prisma.usuario.updateMany({
      where: { id: enlace.usuarioId, email: enlace.email },
      data: { emailVerificado: true },
    });
    // La cuenta cambió de correo después de este envío.
    if (count === 0) throw this.errorEnlace();
  }

  async reenviar(usuarioId: string) {
    const { email, token } = await this.reservarEnvio(usuarioId);
    try {
      await this.enviar(email, token);
    } catch (error) {
      this.logger.error('No se pudo enviar el enlace de verificación', error);
      // Lo que no salió no cuenta para el límite.
      await this.prisma.verificacionCorreo.deleteMany({
        where: { tokenHash: hashToken(token) },
      });
      throw new ServiceUnavailableException('No pudimos enviar el correo');
    }
  }

  enviarSinEsperar(email: string, token: string) {
    this.enviar(email, token).catch((error: unknown) =>
      this.logger.error('No se pudo enviar el enlace de verificación', error),
    );
  }

  // Al cambiar el correo desde el perfil. Si no sale (por el límite o porque
  // falla el envío), el aviso de la pantalla permite pedirlo de nuevo.
  reenviarSinEsperar(usuarioId: string) {
    this.reenviar(usuarioId).catch((error: unknown) =>
      this.logger.warn(`Sin enlace para el correo nuevo: ${String(error)}`),
    );
  }

  // Controla los límites y guarda el enlace, con la cuenta bloqueada: varios
  // pedidos a la vez no pueden pasarse.
  private reservarEnvio(usuarioId: string) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM usuarios WHERE id = ${usuarioId} FOR UPDATE`;
      const { email, emailVerificado } = await tx.usuario.findUniqueOrThrow({
        where: { id: usuarioId },
        select: { email: true, emailVerificado: true },
      });
      if (emailVerificado) {
        throw new ConflictException('Tu correo ya está verificado');
      }

      const ahora = Date.now();
      // Los enlaces duran un día, así que los que quedan son los de las últimas
      // 24 horas.
      await tx.verificacionCorreo.deleteMany({
        where: { usuarioId, expiraEn: { lte: new Date(ahora) } },
      });
      const envios = await tx.verificacionCorreo.findMany({
        where: { usuarioId },
        select: { email: true, creadoEn: true },
        orderBy: { creadoEn: 'desc' },
      });
      if (envios.length >= MAX_POR_DIA) {
        throw demasiadosEnvios(
          'Ya te enviamos varios enlaces hoy. Revisá el correo no deseado o probá de nuevo mañana.',
        );
      }
      // Si cambió de correo no tiene que esperar: al nuevo no se le mandó nada.
      const ultimo = envios.find((envio) => envio.email === email);
      const espera = ultimo
        ? SEGUNDOS_ENTRE_ENVIOS -
          Math.floor((ahora - ultimo.creadoEn.getTime()) / 1000)
        : 0;
      if (espera > 0) {
        throw demasiadosEnvios(
          `Recién te enviamos un enlace. Esperá ${espera} ${espera === 1 ? 'segundo' : 'segundos'} para pedir otro.`,
        );
      }

      const { token, datos } = nuevoEnlace(email);
      await tx.verificacionCorreo.create({ data: { usuarioId, ...datos } });
      return { email, token };
    });
  }

  private enviar(email: string, token: string) {
    const web = this.config.get<string>('WEB_URL') ?? 'http://localhost:5173';
    // El token va después del # para que no quede en los logs de los servidores.
    const enlace = `${web}/verificar#${token}`;
    return this.correo.enviar({
      para: email,
      asunto: 'Verificá tu correo de StockAI',
      texto: [
        'Hay una cuenta de StockAI registrada con este correo.',
        `Para confirmar que es tuyo, entrá a este enlace:\n${enlace}`,
        `El enlace vence en ${HORAS_VALIDEZ} horas.`,
        'Si no creaste la cuenta, ignorá este correo.',
      ].join('\n\n'),
    });
  }

  private errorEnlace() {
    return new GoneException('El enlace no es válido o venció');
  }
}
