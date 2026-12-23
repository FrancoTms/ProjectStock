import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  PayloadTooLargeException,
} from '@nestjs/common';
import type { Response } from 'express';

export const MENSAJE_LOGO_GRANDE = 'El logo no puede pesar más de 1 MB';

// Reconoce la imagen por sus primeros bytes.
const FIRMAS: { tipo: string; es: (b: Buffer) => boolean }[] = [
  {
    tipo: 'image/png',
    es: (b) =>
      b
        .subarray(0, 8)
        .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  },
  {
    tipo: 'image/jpeg',
    es: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  },
  {
    tipo: 'image/webp',
    es: (b) =>
      b.subarray(0, 4).toString('latin1') === 'RIFF' &&
      b.subarray(8, 12).toString('latin1') === 'WEBP',
  },
];

export const tipoDeImagen = (archivo: Buffer) =>
  FIRMAS.find((firma) => firma.es(archivo))?.tipo ?? null;

// Multer corta la subida al pasar el límite y responde en inglés.
@Catch(PayloadTooLargeException)
export class LogoMuyGrandeFilter implements ExceptionFilter {
  catch(_error: PayloadTooLargeException, host: ArgumentsHost) {
    host.switchToHttp().getResponse<Response>().status(413).json({
      statusCode: 413,
      error: 'Payload Too Large',
      message: MENSAJE_LOGO_GRANDE,
    });
  }
}
