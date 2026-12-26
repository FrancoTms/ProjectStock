import { applyDecorators } from '@nestjs/common';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsISO8601,
  IsNotEmpty,
  IsNumber,
  IsPositive,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { SiTieneValor, vacioANull } from '../../auth/dto/opcionales.js';
import { recortar } from '../../auth/dto/recortar.js';
import { SIN_LOTE } from '../lotes.js';

const FECHA = 'La fecha de vencimiento no es válida';

// Una parte de lo que entra: de qué lote es y cuándo vence (HU-02-39).
export class LoteDto {
  @Transform(recortar)
  @IsString({ message: 'Ingresá el lote' })
  @IsNotEmpty({ message: 'Ingresá el lote' })
  @MaxLength(50, { message: 'El lote no puede superar los 50 caracteres' })
  codigo: string;

  // Un día sin hora. Puede haber pasado: también se carga lo que ya venció.
  @Matches(/^20\d{2}-\d{2}-\d{2}$/, { message: FECHA })
  @IsISO8601({ strict: true }, { message: FECHA })
  vencimiento: string;

  // Siempre en la unidad del producto, aunque la cantidad total vaya por bulto.
  @IsNumber(
    { maxDecimalPlaces: 3 },
    { message: 'La cantidad del lote tiene que ser un número' },
  )
  @IsPositive({ message: 'La cantidad del lote tiene que ser mayor que 0' })
  @Max(999_999_999, { message: 'La cantidad del lote es demasiado alta' })
  cantidad: number;
}

const ListaDeLotes = () =>
  applyDecorators(
    IsArray({ message: 'Los lotes no son válidos' }),
    ArrayMaxSize(20, { message: 'Podés indicar hasta 20 lotes por producto' }),
    ValidateNested({ each: true }),
    Type(() => LoteDto),
  );

// Lo que entra, por lote. Hace falta solo en los productos con control de vencimiento.
export const LotesOpcionales = () =>
  applyDecorators(SiTieneValor(), ListaDeLotes());

// De qué lote sale. Vacío = primero lo que vence antes.
export const LoteElegido = () =>
  applyDecorators(
    Transform(vacioANull),
    SiTieneValor(),
    ValidateIf((_, valor) => valor !== SIN_LOTE),
    IsUUID(undefined, { message: 'El lote elegido no es válido' }),
  );

export class VerLotesDto {
  @IsUUID(undefined, { message: 'El producto elegido no es válido' })
  productoId: string;

  @IsUUID(undefined, { message: 'Elegí una sucursal' })
  sucursalId: string;
}

export class IdentificarLotesDto extends VerLotesDto {
  @ListaDeLotes()
  @ArrayNotEmpty({ message: 'Indicá al menos un lote' })
  lotes: LoteDto[];
}
