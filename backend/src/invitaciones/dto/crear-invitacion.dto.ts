import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEmail,
  IsOptional,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { normalizarEmail } from '../../auth/dto/normalizar-email.js';

export class CrearInvitacionDto {
  @Transform(normalizarEmail)
  @IsEmail({}, { message: 'El correo no es válido' })
  @MaxLength(191, { message: 'El correo no puede superar los 191 caracteres' })
  email: string;

  @IsUUID('all', { message: 'Elegí un rol válido' })
  rolId: string;

  // Obligatorias salvo para los administradores, que acceden a todas (HU-01-22).
  @IsOptional()
  @IsArray({ message: 'Elegí al menos una sucursal' })
  @ArrayMaxSize(500, { message: 'Elegiste demasiadas sucursales' })
  @IsUUID('all', {
    each: true,
    message: 'Alguna de las sucursales no es válida',
  })
  sucursalIds?: string[];
}
