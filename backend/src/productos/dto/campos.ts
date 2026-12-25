import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { SiTieneValor, vacioANull } from '../../auth/dto/opcionales.js';
import { recortar } from '../../auth/dto/recortar.js';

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

// El mismo tope está en frontend/src/lib/codigos-barras.ts.
export const MAX_CODIGOS = 20;

const LISTA_CODIGOS = 'Los códigos de barras no son válidos';

// Uno o más (HU-02-19). El dígito verificador se controla al guardar, solo en los que
// se suman: exigirVerificadores().
export const CodigosBarrasOpcionales = () =>
  applyDecorators(
    Transform(({ value }: { value: unknown }) =>
      Array.isArray(value)
        ? value
            .map((codigo) => recortar({ value: codigo }))
            .filter((c) => c !== '')
        : value,
    ),
    IsOptional(),
    IsArray({ message: LISTA_CODIGOS }),
    ArrayMaxSize(MAX_CODIGOS, {
      message: `Se pueden cargar hasta ${MAX_CODIGOS} códigos de barras`,
    }),
    IsString({ each: true, message: LISTA_CODIGOS }),
    MaxLength(50, {
      each: true,
      message: 'El código de barras no puede superar los 50 caracteres',
    }),
    Matches(/^\S+$/, {
      each: true,
      message: 'El código de barras no puede tener espacios',
    }),
  );
