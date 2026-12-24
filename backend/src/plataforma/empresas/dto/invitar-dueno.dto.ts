import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsEmail, MaxLength } from 'class-validator';
import { normalizarEmail } from '../../../auth/dto/normalizar-email.js';

export const CorreoDueno = () =>
  applyDecorators(
    Transform(normalizarEmail),
    IsEmail({}, { message: 'El correo del dueño no es válido' }),
    MaxLength(191, {
      message: 'El correo no puede superar los 191 caracteres',
    }),
  );

export class InvitarDuenoDto {
  @CorreoDueno()
  email: string;
}
