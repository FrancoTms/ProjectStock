import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CorreoService } from '../correo/correo.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { TIPOS_DE_AVISO, type TipoAviso } from './tipos.js';

const MINUTO = 60_000;
// Cada cuánto se buscan correos para mandar.
const INTERVALO = MINUTO / 2;
const POR_TANDA = 50;
// Mientras se manda, el correo queda reservado este tiempo: si el servidor se
// corta en el medio, después se vuelve a intentar.
const RESERVA = 10 * MINUTO;
// Un aviso más viejo que esto ya no se manda.
const VENCE = 24 * 60 * MINUTO;

const PENDIENTE = {
  avisoId: true,
  usuarioId: true,
  recibidoEn: true,
  enviarCorreoEn: true,
  usuario: { select: { email: true, activo: true, emailVerificado: true } },
  aviso: {
    select: {
      tipo: true,
      titulo: true,
      mensaje: true,
      negocio: { select: { nombre: true, estado: true } },
      sucursal: { select: { nombre: true } },
    },
  },
} satisfies Prisma.AvisoUsuarioSelect;

type Pendiente = Prisma.AvisoUsuarioGetPayload<{ select: typeof PENDIENTE }>;

// Manda por correo los avisos de quienes eligieron ese canal (HU-01-30).
// publicarAviso() solo los deja anotados: así la operación no espera al servidor
// de correo, y si se deshace no se manda nada.
@Injectable()
export class EnvioAvisosService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EnvioAvisosService.name);
  private temporizador?: ReturnType<typeof setInterval>;
  private enviando = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly correo: CorreoService,
    private readonly config: ConfigService,
  ) {}

  onModuleInit() {
    // En los tests se llama a enviarPendientes() a mano.
    if (this.config.get<string>('NODE_ENV') === 'test') return;
    this.temporizador = setInterval(() => void this.revisar(), INTERVALO);
    this.temporizador.unref();
  }

  onModuleDestroy() {
    clearInterval(this.temporizador);
  }

  // `filtro` acota a qué avisos, para los tests.
  async enviarPendientes(
    ahora = new Date(),
    filtro: Prisma.AvisoUsuarioWhereInput = {},
  ) {
    const pendientes = await this.prisma.avisoUsuario.findMany({
      where: { AND: [filtro, { enviarCorreoEn: { lte: ahora } }] },
      orderBy: { enviarCorreoEn: 'asc' },
      take: POR_TANDA,
      select: PENDIENTE,
    });
    for (const pendiente of pendientes) await this.procesar(pendiente, ahora);
  }

  private async revisar() {
    // La tanda anterior puede tardar más que el intervalo.
    if (this.enviando) return;
    this.enviando = true;
    try {
      await this.enviarPendientes();
    } catch (error) {
      this.logger.error('No se pudieron enviar los avisos por correo', error);
    } finally {
      this.enviando = false;
    }
  }

  private async procesar(pendiente: Pendiente, ahora: Date) {
    const { avisoId, usuarioId, recibidoEn, enviarCorreoEn, usuario } =
      pendiente;
    const antiguedad = ahora.getTime() - recibidoEn.getTime();
    // Un correo sin verificar puede ser de otra persona.
    const seManda =
      usuario.activo && usuario.emailVerificado && antiguedad < VENCE;

    // La condición sobre la fecha evita mandarlo dos veces si hay más de un
    // servidor: solo uno lo reserva.
    const { count } = await this.prisma.avisoUsuario.updateMany({
      where: { avisoId, usuarioId, enviarCorreoEn },
      data: {
        enviarCorreoEn: seManda ? new Date(ahora.getTime() + RESERVA) : null,
      },
    });
    if (!count || !seManda) return;

    let proximo: Date | null = null;
    try {
      await this.correo.enviar(this.redactar(pendiente));
    } catch (error) {
      this.logger.error('No se pudo enviar un aviso por correo', error);
      // Cada vez espera más: tanto como lleva esperando el aviso.
      proximo = new Date(ahora.getTime() + Math.max(MINUTO, antiguedad));
    }
    // updateMany: el usuario o la empresa pudieron borrarse mientras tanto.
    await this.prisma.avisoUsuario.updateMany({
      where: { avisoId, usuarioId },
      data: { enviarCorreoEn: proximo },
    });
  }

  private redactar({ usuario, aviso }: Pendiente) {
    const web = this.config.get<string>('WEB_URL') ?? 'http://localhost:5173';
    const { ruta, obligatorio } = TIPOS_DE_AVISO[aviso.tipo as TipoAviso];
    const origen = [aviso.negocio.nombre, aviso.sucursal?.nombre]
      .filter(Boolean)
      .join(' · ');
    return {
      para: usuario.email,
      asunto: aviso.titulo,
      texto: [
        aviso.mensaje,
        // Con la empresa de baja no se puede ingresar (HU-01-33).
        ...(aviso.negocio.estado === 'BAJA'
          ? []
          : [`Para verlo en StockAI, entrá a:\n${web}${ruta}`]),
        `Empresa: ${origen}`,
        obligatorio
          ? 'Es un aviso de seguridad de tu cuenta: se envía siempre.'
          : `Para elegir qué avisos recibís por correo, entrá a:\n${web}/perfil/avisos`,
      ].join('\n\n'),
    };
  }
}
