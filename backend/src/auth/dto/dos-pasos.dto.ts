import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class ConfirmarDosPasosDto {
  @IsString({ message: 'El código es obligatorio' })
  @IsNotEmpty({ message: 'El código es obligatorio' })
  @MaxLength(30, { message: 'El código no es válido' })
  codigo: string;
}

export class DesactivarDosPasosDto {
  @IsString({ message: 'La contraseña actual es obligatoria' })
  @IsNotEmpty({ message: 'La contraseña actual es obligatoria' })
  password: string;
}
