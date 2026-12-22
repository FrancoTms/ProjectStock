import { Transform } from 'class-transformer';
import { IsEmail, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { normalizarEmail } from './normalizar-email.js';
import { PasswordNueva } from './password-nueva.decorator.js';

const recortar = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class RegistroDto {
  @Transform(recortar)
  @IsString({ message: 'El nombre es obligatorio' })
  @IsNotEmpty({ message: 'El nombre es obligatorio' })
  @MaxLength(100, { message: 'El nombre no puede superar los 100 caracteres' })
  nombre: string;

  @Transform(normalizarEmail)
  @IsEmail({}, { message: 'El correo no es válido' })
  @MaxLength(191, { message: 'El correo no puede superar los 191 caracteres' })
  email: string;

  @PasswordNueva()
  password: string;
}
