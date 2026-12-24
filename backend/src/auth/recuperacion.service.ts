import { GoneException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { hash } from 'bcrypt';
import { avisarSeguridad } from '../avisos/publicar-aviso.js';
import { CorreoService } from '../correo/correo.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { BCRYPT_ROUNDS } from './auth.service.js';
import { RecuperacionDto } from './dto/recuperacion.dto.js';
import { RestablecimientoDto } from './dto/restablecimiento.dto.js';
import { crearToken, hashToken } from './token-enlace.js';

const MINUTOS_VALIDEZ = 30;

@Injectable()
export class RecuperacionService {
  private readonly logger = new Logger(RecuperacionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly correo: CorreoService,
    private readonly config: ConfigService,
  ) {}

  // No espera al envío: si lo hiciera, la demora o un error del correo
  // revelarían que la cuenta existe.
  solicitar({ email }: RecuperacionDto) {
    this.enviarEnlace(email).catch((error: unknown) =>
      this.logger.error('No se pudo enviar el enlace de recuperación', error),
    );
  }

  async restablecer({ token, password }: RestablecimientoDto) {
    const ahora = new Date();
    const recuperacion = await this.prisma.recuperacionPassword.findUnique({
      where: { tokenHash: hashToken(token) },
    });
    if (!recuperacion || recuperacion.expiraEn <= ahora) {
      throw this.errorEnlace();
    }

    const { usuarioId } = recuperacion;
    const passwordHash = await hash(password, BCRYPT_ROUNDS);

    await this.prisma.$transaction(async (tx) => {
      // Va primero porque bloquea la fila del usuario: dos restablecimientos
      // simultáneos se procesan de a uno.
      const { dosPasosDesde } = await tx.usuario.update({
        where: { id: usuarioId },
        data: { passwordHash },
        select: { dosPasosDesde: true },
      });
      // Con la verificación en dos pasos el bloqueo sigue: si no, quien entró al
      // correo podría probar códigos sin límite (HU-01-16).
      if (!dosPasosDesde) {
        await tx.usuario.update({
          where: { id: usuarioId },
          data: { intentosFallidos: 0, bloqueadoHasta: null },
        });
      }
      const { count } = await tx.recuperacionPassword.deleteMany({
        where: { id: recuperacion.id },
      });
      // Otro pedido usó el enlace mientras tanto: se deshace el cambio.
      if (count === 0) throw this.errorEnlace();

      await tx.recuperacionPassword.deleteMany({ where: { usuarioId } });
      await tx.sesion.deleteMany({ where: { usuarioId } });
      await avisarSeguridad(tx, usuarioId, {
        titulo: 'Cambió la contraseña de tu cuenta',
        mensaje:
          'Se cambió con un enlace de recuperación. Si no fuiste vos, pedí otro enlace desde el inicio de sesión y cambiá también la contraseña de tu correo.',
      });
    });
  }

  private async enviarEnlace(email: string) {
    const usuario = await this.prisma.usuario.findUnique({
      where: { email },
      select: { id: true, activo: true, esCompartida: true },
    });
    // La contraseña de la cuenta compartida la cambia el administrador: si no,
    // cualquiera con acceso al correo del local podría cambiarla.
    if (!usuario?.activo || usuario.esCompartida) return;

    const ahora = Date.now();
    await this.prisma.recuperacionPassword.deleteMany({
      where: { usuarioId: usuario.id, expiraEn: { lte: new Date(ahora) } },
    });
    const { token, tokenHash } = crearToken();
    await this.prisma.recuperacionPassword.create({
      data: {
        usuarioId: usuario.id,
        tokenHash,
        expiraEn: new Date(ahora + MINUTOS_VALIDEZ * 60_000),
      },
    });

    const web = this.config.get<string>('WEB_URL') ?? 'http://localhost:5173';
    // El token va después del # para que no quede en los logs de los servidores.
    const enlace = `${web}/restablecer#${token}`;
    await this.correo.enviar({
      para: email,
      asunto: 'Restablecé tu contraseña de StockAI',
      texto: [
        'Recibimos un pedido para restablecer la contraseña de tu cuenta de StockAI.',
        `Para elegir una nueva, entrá a este enlace:\n${enlace}`,
        `El enlace vence en ${MINUTOS_VALIDEZ} minutos y se puede usar una sola vez.`,
        'Si no lo pediste, ignorá este correo: tu contraseña no cambia.',
      ].join('\n\n'),
    });
  }

  private errorEnlace() {
    return new GoneException('El enlace no es válido, venció o ya se usó');
  }
}
