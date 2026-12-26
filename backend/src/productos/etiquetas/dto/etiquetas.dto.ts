import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Filtro } from '../../dto/filtros-de-listado.dto.js';
import { CODIGOS_FORMATO, type CodigoFormato } from '../formatos.js';

// Los mismos topes están en frontend/src/lib/etiquetas.ts.
const MAXIMO_PRODUCTOS = 500;
export const MAXIMO_ETIQUETAS = 2000;

const MUCHOS = `Podés elegir hasta ${MAXIMO_PRODUCTOS} productos`;
const CANTIDAD =
  'La cantidad de etiquetas tiene que ser un número entero, desde 1';

// Para elegir de qué productos imprimir.
export class BuscarParaEtiquetasDto {
  // Nombre, SKU o código de barras.
  @Filtro()
  @IsString({ message: 'La búsqueda no es válida' })
  @MaxLength(100, {
    message: 'La búsqueda no puede superar los 100 caracteres',
  })
  buscar?: string | null;

  // Uno solo. Si agrupa variantes, vienen todas.
  @Filtro()
  @IsUUID(undefined, { message: 'El producto no es válido' })
  producto?: string | null;
}

export class GenerarCodigosDto {
  @IsArray({ message: 'Elegí al menos un producto' })
  @ArrayNotEmpty({ message: 'Elegí al menos un producto' })
  @ArrayMaxSize(MAXIMO_PRODUCTOS, { message: MUCHOS })
  @ArrayUnique({ message: 'Hay un producto repetido' })
  @IsUUID(undefined, {
    each: true,
    message: 'Alguno de los productos elegidos no es válido',
  })
  productoIds: string[];
}

class CantidadDeEtiquetasDto {
  @IsUUID(undefined, { message: 'El producto elegido no es válido' })
  productoId: string;

  @IsInt({ message: CANTIDAD })
  @Min(1, { message: CANTIDAD })
  @Max(MAXIMO_ETIQUETAS, {
    message: `Podés imprimir hasta ${MAXIMO_ETIQUETAS} etiquetas a la vez`,
  })
  cantidad: number;
}

export class ImprimirEtiquetasDto {
  @IsIn(CODIGOS_FORMATO, { message: 'Elegí el tamaño de las etiquetas' })
  formato: CodigoFormato;

  @IsArray({ message: 'Agregá al menos un producto' })
  @ArrayNotEmpty({ message: 'Agregá al menos un producto' })
  @ArrayMaxSize(MAXIMO_PRODUCTOS, { message: MUCHOS })
  @ArrayUnique((p?: CantidadDeEtiquetasDto) => p?.productoId, {
    message: 'Hay un producto repetido',
  })
  @ValidateNested({ each: true })
  @Type(() => CantidadDeEtiquetasDto)
  productos: CantidadDeEtiquetasDto[];
}
