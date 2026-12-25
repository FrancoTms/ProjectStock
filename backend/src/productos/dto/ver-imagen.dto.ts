import { IsIn, IsOptional } from 'class-validator';
import { TAMANOS, type Tamano } from '../imagen-productos.service.js';

export class VerImagenDto {
  // Sin indicar, la grande.
  @IsOptional()
  @IsIn(Object.keys(TAMANOS), { message: 'El tamaño no es válido' })
  tamano?: Tamano;
}
