import { Transform } from 'class-transformer';
import {
  IsIn,
  IsISO8601,
  IsNotEmpty,
  IsNumber,
  IsPositive,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
} from 'class-validator';
import { recortar } from '../../auth/dto/recortar.js';
import {
  Filtro,
  FiltrosDeListadoDto,
} from '../../productos/dto/filtros-de-listado.dto.js';
import { STOCK_MAXIMO } from './ajustar-stock.dto.js';

const HASTA_CUANDO = 'Indicá hasta qué día se reserva';

export class ReservarDto {
  @IsUUID(undefined, { message: 'El producto elegido no es válido' })
  productoId: string;

  @IsUUID(undefined, { message: 'Elegí una sucursal' })
  sucursalId: string;

  // Cuántos decimales acepta depende de la unidad del producto.
  @IsNumber(
    { maxDecimalPlaces: 3 },
    { message: 'La cantidad tiene que ser un número, con hasta 3 decimales' },
  )
  @IsPositive({ message: 'La cantidad tiene que ser mayor que 0' })
  @Max(STOCK_MAXIMO, { message: 'La cantidad es demasiado alta' })
  cantidad: number;

  // Para quién es.
  @Transform(recortar)
  @IsString({ message: 'Indicá para quién es la reserva' })
  @IsNotEmpty({ message: 'Indicá para quién es la reserva' })
  @MaxLength(120, {
    message: 'La referencia puede tener hasta 120 caracteres',
  })
  referencia: string;

  // Ese día todavía vale: "2027-01-31".
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: HASTA_CUANDO })
  @IsISO8601({ strict: true }, { message: HASTA_CUANDO })
  vencimiento: string;
}

export const ESTADOS_RESERVA = ['VIGENTE', 'VENCIDA', 'CANCELADA'] as const;

export type EstadoReserva = (typeof ESTADOS_RESERVA)[number];

// buscar encuentra también por la referencia.
export class ListarReservasDto extends FiltrosDeListadoDto {
  // Sin indicar, las vigentes.
  @Filtro()
  @IsIn(ESTADOS_RESERVA, { message: 'El estado no es válido' })
  estado?: EstadoReserva | null;
}
