import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { normalizarCodigoPlan } from '../../planes/dto/normalizar-codigo-plan.js';
import { normalizarEmail } from './normalizar-email.js';
import { PasswordNueva } from './password-nueva.decorator.js';
import { recortar } from './recortar.js';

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

  // Plan elegido en la comparación (HU-01-38). Si no viene, se pide al ingresar.
  @IsOptional()
  @Transform(normalizarCodigoPlan)
  @IsString({ message: 'El plan no es válido' })
  @IsNotEmpty({ message: 'El plan no es válido' })
  plan?: string;
}
