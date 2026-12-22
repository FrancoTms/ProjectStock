import { Transform } from 'class-transformer';
import { IsEmail } from 'class-validator';
import { normalizarEmail } from './normalizar-email.js';

export class RecuperacionDto {
  @Transform(normalizarEmail)
  @IsEmail({}, { message: 'El correo no es válido' })
  email: string;
}
