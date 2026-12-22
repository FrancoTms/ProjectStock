import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport } from 'nodemailer';

export type Correo = { para: string; asunto: string; texto: string };

@Injectable()
export class CorreoService {
  private readonly logger = new Logger(CorreoService.name);
  private readonly transporte?: ReturnType<typeof createTransport>;

  constructor(config: ConfigService) {
    const url = config.get<string>('SMTP_URL');
    if (url) {
      this.transporte = createTransport(url, {
        from: config.getOrThrow<string>('MAIL_FROM'),
      });
    } else if (config.get<string>('NODE_ENV') === 'production') {
      throw new Error('Falta configurar SMTP_URL para enviar correos');
    }
  }

  async enviar({ para, asunto, texto }: Correo) {
    if (!this.transporte) {
      // Solo en desarrollo: permite probar sin un servidor de correo.
      this.logger.warn(
        `SMTP_URL sin configurar, no se envía el correo.\nPara: ${para}\nAsunto: ${asunto}\n\n${texto}`,
      );
      return;
    }
    await this.transporte.sendMail({ to: para, subject: asunto, text: texto });
  }
}
