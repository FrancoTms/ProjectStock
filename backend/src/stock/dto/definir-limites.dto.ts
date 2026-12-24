import { applyDecorators } from '@nestjs/common';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsNumber,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
import { SiTieneValor } from '../../auth/dto/opcionales.js';

// Cuántos decimales acepta depende de la unidad de cada producto.
const Limite = (que: string) => {
  const message = `El ${que} tiene que ser un número desde 0, con hasta 3 decimales`;
  return applyDecorators(
    SiTieneValor(),
    IsNumber({ maxDecimalPlaces: 3 }, { message }),
    Min(0, { message }),
    Max(999_999_999, { message: `El ${que} es demasiado alto` }),
  );
};

const Ids = (vacio: string, noValido: string, maximo: number, exceso: string) =>
  applyDecorators(
    IsArray({ message: vacio }),
    ArrayNotEmpty({ message: vacio }),
    ArrayMaxSize(maximo, { message: exceso }),
    ArrayUnique({ message: noValido }),
    IsUUID(undefined, { each: true, message: noValido }),
  );

// Los mismos valores para todos los productos y sucursales que se indiquen. Un límite
// que no viene queda como está; null lo quita.
export class DefinirLimitesDto {
  @Ids(
    'Elegí al menos un producto',
    'Los productos elegidos no son válidos',
    200,
    'Podés cambiar hasta 200 productos a la vez',
  )
  productoIds: string[];

  @Ids(
    'Elegí al menos una sucursal',
    'Las sucursales elegidas no son válidas',
    200,
    'Podés cambiar hasta 200 sucursales a la vez',
  )
  sucursalIds: string[];

  @Limite('mínimo')
  minimo?: number | null;

  @Limite('máximo')
  maximo?: number | null;
}
