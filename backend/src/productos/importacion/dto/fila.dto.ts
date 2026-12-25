import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsNumber, IsString, Max, MaxLength, Min } from 'class-validator';
import { unirEspacios } from '../../../auth/dto/recortar.js';
import { DatosProductoDto } from '../../dto/crear-producto.dto.js';

const NombreCategoria = (que: string) =>
  applyDecorators(
    Transform(unirEspacios),
    IsString({ message: `La ${que} no es válida` }),
    MaxLength(60, { message: `La ${que} no puede superar los 60 caracteres` }),
  );

const STOCK_NO_VALIDO =
  'El stock inicial tiene que ser un número desde 0, con hasta 3 decimales';

// Una fila del archivo: los datos de un producto, con las mismas reglas que el alta. La
// categoría va con su nombre. Lo que está vacío no viene.
export class FilaDto extends DatosProductoDto {
  @NombreCategoria('categoría')
  categoria?: string;

  @NombreCategoria('subcategoría')
  subcategoria?: string;

  // Cuántos decimales acepta depende de la unidad.
  @IsNumber({ maxDecimalPlaces: 3 }, { message: STOCK_NO_VALIDO })
  @Min(0, { message: STOCK_NO_VALIDO })
  @Max(999_999_999, { message: 'El stock inicial es demasiado alto' })
  stockInicial?: number;
}
