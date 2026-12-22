import { IsNotEmpty, IsString } from 'class-validator';
import { PasswordNueva } from './password-nueva.decorator.js';

export class RestablecimientoDto {
  @IsString({ message: 'El enlace es obligatorio' })
  @IsNotEmpty({ message: 'El enlace es obligatorio' })
  token: string;

  @PasswordNueva()
  password: string;
}
