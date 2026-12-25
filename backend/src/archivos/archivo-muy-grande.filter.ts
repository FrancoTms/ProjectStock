import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  PayloadTooLargeException,
} from '@nestjs/common';
import type { Response } from 'express';

// Multer corta la subida al pasar el límite y responde en inglés.
@Catch(PayloadTooLargeException)
export class ArchivoMuyGrandeFilter implements ExceptionFilter {
  constructor(private readonly mensaje: string) {}

  catch(_error: PayloadTooLargeException, host: ArgumentsHost) {
    host.switchToHttp().getResponse<Response>().status(413).json({
      statusCode: 413,
      error: 'Payload Too Large',
      message: this.mensaje,
    });
  }
}
