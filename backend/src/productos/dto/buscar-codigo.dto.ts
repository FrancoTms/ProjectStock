import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { recortar } from '../../auth/dto/recortar.js';

// Lo que se escaneó: el código entero, no una parte.
export class BuscarCodigoDto {
  @Transform(recortar)
  @IsString({ message: 'El código no es válido' })
  @IsNotEmpty({ message: 'Escaneá o escribí un código' })
  @MaxLength(100, { message: 'El código no puede superar los 100 caracteres' })
  codigo: string;
}
