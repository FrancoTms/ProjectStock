import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { recortar } from '../../auth/dto/recortar.js';

export class AnularMovimientoDto {
  // Queda como observación de la anulación.
  @Transform(recortar)
  @IsString({ message: 'Indicá por qué lo anulás' })
  @IsNotEmpty({ message: 'Indicá por qué lo anulás' })
  @MaxLength(300, { message: 'El motivo puede tener hasta 300 caracteres' })
  motivo: string;
}
