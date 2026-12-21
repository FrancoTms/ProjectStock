import { applyDecorators } from '@nestjs/common';
import { IsByteLength, IsString, Matches, MinLength } from 'class-validator';

// Política de contraseñas, común al registro y al restablecimiento.
export const PasswordNueva = () =>
  applyDecorators(
    IsString({ message: 'La contraseña es obligatoria' }),
    MinLength(8, { message: 'La contraseña debe tener al menos 8 caracteres' }),
    // bcrypt ignora todo lo que pase de 72 bytes.
    IsByteLength(0, 72, { message: 'La contraseña es demasiado larga' }),
    Matches(/\p{Lu}/u, { message: 'La contraseña debe tener una mayúscula' }),
    Matches(/\d/, { message: 'La contraseña debe tener un número' }),
  );
