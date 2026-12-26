import { Transform } from 'class-transformer';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { recortar } from '../../auth/dto/recortar.js';

export class BuscarDto {
  @Transform(recortar)
  @IsString({ message: 'La búsqueda no es válida' })
  @MinLength(2, { message: 'Escribí al menos 2 caracteres' })
  @MaxLength(100, {
    message: 'La búsqueda no puede superar los 100 caracteres',
  })
  buscar: string;
}
