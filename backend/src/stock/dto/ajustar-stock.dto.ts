import { Transform } from 'class-transformer';
import {
  IsIn,
  IsNumber,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { SiTieneValor, vacioANull } from '../../auth/dto/opcionales.js';
import { MotivoMovimiento } from '../../generated/prisma/client.js';

export const OPERACIONES = ['SUMAR', 'RESTAR', 'FIJAR'] as const;

export type Operacion = (typeof OPERACIONES)[number];

// Lo que entra en la base (decimal 12,3), en enteros.
export const STOCK_MAXIMO = 999_999_999;

const NO_VALIDA =
  'La cantidad tiene que ser un número desde 0, con hasta 3 decimales';

export class AjustarStockDto {
  @IsUUID(undefined, { message: 'Elegí una sucursal' })
  sucursalId: string;

  @IsUUID(undefined, { message: 'El producto elegido no es válido' })
  productoId: string;

  @IsIn(OPERACIONES, { message: 'Elegí si sumás, restás o fijás la cantidad' })
  operacion: Operacion;

  // Siempre positiva: el signo lo da la operación. Cuántos decimales acepta depende
  // de la unidad del producto.
  @IsNumber({ maxDecimalPlaces: 3 }, { message: NO_VALIDA })
  @Min(0, { message: NO_VALIDA })
  @Max(STOCK_MAXIMO, { message: 'La cantidad es demasiado alta' })
  cantidad: number;

  // El que se veía al confirmar. Si ya no es ese, el resultado sería otro.
  @IsNumber({ maxDecimalPlaces: 3 }, { message: 'Falta el stock actual' })
  stockActual: number;

  @IsIn(Object.values(MotivoMovimiento), { message: 'Elegí el motivo' })
  motivo: MotivoMovimiento;

  @Transform(vacioANull)
  @SiTieneValor()
  @IsString({ message: 'La observación no es válida' })
  @MaxLength(300, {
    message: 'La observación puede tener hasta 300 caracteres',
  })
  observacion?: string | null;
}
