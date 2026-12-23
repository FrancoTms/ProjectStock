import { Transform } from 'class-transformer';
import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { normalizarEmail } from './normalizar-email.js';

export class LoginDto {
  @Transform(normalizarEmail)
  @IsString({ message: 'El correo es obligatorio' })
  @IsNotEmpty({ message: 'El correo es obligatorio' })
  email: string;

  @IsString({ message: 'La contraseña es obligatoria' })
  @IsNotEmpty({ message: 'La contraseña es obligatoria' })
  password: string;

  // Segundo paso (HU-01-16): el código de la app o uno de recuperación.
  @IsOptional()
  @IsString({ message: 'El código no es válido' })
  @MaxLength(30, { message: 'El código no es válido' })
  codigo?: string | null;
}
