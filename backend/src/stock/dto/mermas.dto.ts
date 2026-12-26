import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsIn,
  IsNumber,
  IsPositive,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { Dia } from '../../auditoria/dto/listar-actividad.dto.js';
import { SiTieneValor, vacioANull } from '../../auth/dto/opcionales.js';
import type { MotivoMovimiento } from '../../generated/prisma/client.js';
import { Filtro } from '../../productos/dto/filtros-de-listado.dto.js';
import { STOCK_MAXIMO } from './ajustar-stock.dto.js';
import { LoteElegido } from './lotes.dto.js';

// Las que se cargan a mano. En el movimiento van como motivo.
const TIPOS_A_MANO = [
  'ROTURA',
  'VENCIDO',
  'ROBO',
  'CONSUMO_INTERNO',
] as const satisfies MotivoMovimiento[];

// Todas: también lo que no llegó en una transferencia (HU-02-32). Los demás motivos son
// de los ajustes.
export const TIPOS_MERMA = [
  ...TIPOS_A_MANO,
  'FALTANTE',
] as const satisfies MotivoMovimiento[];

export type TipoMerma = (typeof TIPOS_MERMA)[number];

class CantidadPerdidaDto {
  @IsUUID(undefined, { message: 'El producto elegido no es válido' })
  productoId: string;

  // Cuántos decimales acepta depende de la unidad del producto.
  @IsNumber(
    { maxDecimalPlaces: 3 },
    { message: 'La cantidad tiene que ser un número, con hasta 3 decimales' },
  )
  @IsPositive({ message: 'La cantidad tiene que ser mayor que 0' })
  @Max(STOCK_MAXIMO, { message: 'La cantidad es demasiado alta' })
  cantidad: number;

  // De cuál sale (HU-02-39). Sin indicar, primero lo que vence antes.
  @LoteElegido()
  loteId?: string | null;
}

export class RegistrarMermaDto {
  @IsUUID(undefined, { message: 'Elegí una sucursal' })
  sucursalId: string;

  // El mismo para todos los productos.
  @IsIn(TIPOS_A_MANO, { message: 'Elegí el tipo de merma' })
  tipo: (typeof TIPOS_A_MANO)[number];

  @Transform(vacioANull)
  @SiTieneValor()
  @IsString({ message: 'La observación no es válida' })
  @MaxLength(300, {
    message: 'La observación puede tener hasta 300 caracteres',
  })
  observacion?: string | null;

  @IsArray({ message: 'Agregá al menos un producto' })
  @ArrayNotEmpty({ message: 'Agregá al menos un producto' })
  @ArrayMaxSize(200, {
    message: 'Podés registrar hasta 200 productos a la vez',
  })
  @ArrayUnique((p?: CantidadPerdidaDto) => p?.productoId, {
    message: 'Hay un producto repetido',
  })
  @ValidateNested({ each: true })
  @Type(() => CantidadPerdidaDto)
  productos: CantidadPerdidaDto[];
}

export class FiltrosMermasDto {
  // Sin indicar, la elegida en la barra superior o, con "todas", cada una.
  @Filtro()
  @IsUUID(undefined, { message: 'La sucursal no es válida' })
  sucursal?: string | null;

  @Filtro()
  @IsIn(TIPOS_MERMA, { message: 'El tipo no es válido' })
  tipo?: TipoMerma | null;

  @Dia()
  desde?: string | null;

  @Dia()
  hasta?: string | null;
}
