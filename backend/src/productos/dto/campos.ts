import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import {
  IsNumber,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { SiTieneValor, vacioANull } from '../../auth/dto/opcionales.js';

// Los datos que tienen tanto un producto como cada una de sus variantes.

export const Importe = (que: string) => {
  const message = `El ${que} tiene que ser un número desde 0, con hasta dos decimales`;
  return applyDecorators(
    IsNumber({ maxDecimalPlaces: 2 }, { message }),
    Min(0, { message }),
    Max(9_999_999_999, { message: `El ${que} es demasiado alto` }),
  );
};

// Vacío = lo genera el sistema.
export const SkuOpcional = () =>
  applyDecorators(
    Transform(vacioANull),
    SiTieneValor(),
    IsString({ message: 'El SKU no es válido' }),
    MaxLength(50, { message: 'El SKU no puede superar los 50 caracteres' }),
  );

export const CodigoBarrasOpcional = () =>
  applyDecorators(
    Transform(vacioANull),
    SiTieneValor(),
    IsString({ message: 'El código de barras no es válido' }),
    MaxLength(50, {
      message: 'El código de barras no puede superar los 50 caracteres',
    }),
    Matches(/^\S+$/, {
      message: 'El código de barras no puede tener espacios',
    }),
  );
