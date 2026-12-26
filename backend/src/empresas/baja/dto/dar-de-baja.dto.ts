import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString } from 'class-validator';
import { recortar } from '../../../auth/dto/recortar.js';

export class DarDeBajaDto {
  @Transform(recortar)
  @IsString({ message: 'Escribí el nombre de la empresa' })
  @IsNotEmpty({ message: 'Escribí el nombre de la empresa' })
  nombre: string;

  @IsString({ message: 'La contraseña actual es obligatoria' })
  @IsNotEmpty({ message: 'La contraseña actual es obligatoria' })
  password: string;
}
