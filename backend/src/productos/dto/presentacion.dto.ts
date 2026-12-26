import { Transform } from 'class-transformer';
import {
  IsNotEmpty,
  IsNumber,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { SiTieneValor, vacioANull } from '../../auth/dto/opcionales.js';
import { recortar } from '../../auth/dto/recortar.js';

const UNIDADES_NO_VALIDAS =
  'Lo que trae tiene que ser un número mayor que 0, con hasta 3 decimales';

// Al editarla van todos los datos: sin código de barras, se le quita el que tenía.
export class PresentacionDto {
  @Transform(recortar)
  @IsString({ message: 'Ingresá el nombre, por ejemplo Caja' })
  @IsNotEmpty({ message: 'Ingresá el nombre, por ejemplo Caja' })
  @MaxLength(50, { message: 'El nombre no puede superar los 50 caracteres' })
  nombre: string;

  // Cuántos decimales acepta depende de la unidad del producto.
  @IsNumber({ maxDecimalPlaces: 3 }, { message: UNIDADES_NO_VALIDAS })
  @Min(0.001, { message: UNIDADES_NO_VALIDAS })
  @Max(999_999_999, { message: 'Lo que trae es demasiado alto' })
  unidades: number;

  @Transform(vacioANull)
  @SiTieneValor()
  @IsString({ message: 'El código de barras no es válido' })
  @MaxLength(50, {
    message: 'El código de barras no puede superar los 50 caracteres',
  })
  @Matches(/^\S+$/, { message: 'El código de barras no puede tener espacios' })
  codigoBarras?: string | null;
}
