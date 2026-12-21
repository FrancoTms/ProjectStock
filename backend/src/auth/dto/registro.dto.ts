import { Transform } from 'class-transformer';
import {
  IsByteLength,
  IsEmail,
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

const recortar = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

const normalizarEmail = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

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

  @IsString({ message: 'La contraseña es obligatoria' })
  @MinLength(8, { message: 'La contraseña debe tener al menos 8 caracteres' })
  // bcrypt ignora todo lo que pase de 72 bytes.
  @IsByteLength(0, 72, { message: 'La contraseña es demasiado larga' })
  @Matches(/\p{Lu}/u, { message: 'La contraseña debe tener una mayúscula' })
  @Matches(/\d/, { message: 'La contraseña debe tener un número' })
  password: string;
}
