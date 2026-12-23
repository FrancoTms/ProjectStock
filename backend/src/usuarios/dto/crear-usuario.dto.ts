import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { normalizarEmail } from '../../auth/dto/normalizar-email.js';
import { PasswordNueva } from '../../auth/dto/password-nueva.decorator.js';
import { recortar } from '../../auth/dto/recortar.js';

export class CrearUsuarioDto {
  @Transform(recortar)
  @IsString({ message: 'El nombre es obligatorio' })
  @IsNotEmpty({ message: 'El nombre es obligatorio' })
  @MaxLength(100, { message: 'El nombre no puede superar los 100 caracteres' })
  nombre: string;

  @IsOptional()
  @Transform((params) => {
    const valor = recortar(params);
    return valor === '' ? null : valor;
  })
  @IsString({ message: 'El apellido no es válido' })
  @MaxLength(100, {
    message: 'El apellido no puede superar los 100 caracteres',
  })
  apellido?: string | null;

  // También la cuenta compartida necesita uno, por ejemplo el del local.
  @Transform(normalizarEmail)
  @IsEmail({}, { message: 'El correo no es válido' })
  @MaxLength(191, { message: 'El correo no puede superar los 191 caracteres' })
  email: string;

  // Contraseña inicial: la define el administrador.
  @PasswordNueva()
  password: string;

  @IsUUID('all', { message: 'Elegí un rol válido' })
  rolId: string;
}
