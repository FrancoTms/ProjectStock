import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { PasswordNueva } from '../../auth/dto/password-nueva.decorator.js';
import { recortar } from '../../auth/dto/recortar.js';

export class EnlaceInvitacionDto {
  @IsString({ message: 'El enlace es obligatorio' })
  @IsNotEmpty({ message: 'El enlace es obligatorio' })
  token: string;
}

// Sin correo: es el de la invitación y no se puede cambiar.
export class AceptarConCuentaNuevaDto extends EnlaceInvitacionDto {
  @Transform(recortar)
  @IsString({ message: 'El nombre es obligatorio' })
  @IsNotEmpty({ message: 'El nombre es obligatorio' })
  @MaxLength(100, { message: 'El nombre no puede superar los 100 caracteres' })
  nombre: string;

  @PasswordNueva()
  password: string;
}
