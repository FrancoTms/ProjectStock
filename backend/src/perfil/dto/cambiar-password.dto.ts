import { IsNotEmpty, IsString } from 'class-validator';
import { PasswordNueva } from '../../auth/dto/password-nueva.decorator.js';

export class CambiarPasswordDto {
  @IsString({ message: 'La contraseña actual es obligatoria' })
  @IsNotEmpty({ message: 'La contraseña actual es obligatoria' })
  passwordActual: string;

  @PasswordNueva()
  passwordNueva: string;
}
