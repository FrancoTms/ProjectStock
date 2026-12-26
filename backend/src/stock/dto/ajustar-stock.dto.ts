import { applyDecorators } from '@nestjs/common';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsIn,
  IsNumber,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { SiTieneValor, vacioANull } from '../../auth/dto/opcionales.js';
import type { MotivoMovimiento } from '../../generated/prisma/client.js';
import { BuscarCodigoDto } from '../../productos/dto/buscar-codigo.dto.js';
import { Filtro } from '../../productos/dto/filtros-de-listado.dto.js';
import { BultoDto, BultoOpcional } from './bulto.dto.js';
import { LoteDto, LoteElegido, LotesOpcionales } from './lotes.dto.js';

export const OPERACIONES = ['SUMAR', 'RESTAR', 'FIJAR'] as const;

export type Operacion = (typeof OPERACIONES)[number];

// Los demás motivos son de las mermas (HU-02-26).
export const MOTIVOS_AJUSTE = [
  'ERROR_DE_CARGA',
  'DIFERENCIA_DE_RECUENTO',
  'DEVOLUCION',
  'OTRO',
] as const satisfies MotivoMovimiento[];

export type MotivoAjuste = (typeof MOTIVOS_AJUSTE)[number];

// Lo que entra en la base (decimal 12,3), en enteros.
export const STOCK_MAXIMO = 999_999_999;

const NO_VALIDA =
  'La cantidad tiene que ser un número desde 0, con hasta 3 decimales';

// Siempre positiva: el signo lo da la operación. Cuántos decimales acepta depende de
// la unidad del producto.
export const Cantidad = () =>
  applyDecorators(
    IsNumber({ maxDecimalPlaces: 3 }, { message: NO_VALIDA }),
    Min(0, { message: NO_VALIDA }),
    Max(STOCK_MAXIMO, { message: 'La cantidad es demasiado alta' }),
  );

// El que se veía al confirmar. Si ya no es ese, el resultado sería otro.
const StockActual = () =>
  IsNumber({ maxDecimalPlaces: 3 }, { message: 'Falta el stock actual' });

class CantidadAjustadaDto {
  @IsUUID(undefined, { message: 'El producto elegido no es válido' })
  productoId: string;

  @Cantidad()
  cantidad: number;

  @StockActual()
  stockActual: number;

  @BultoOpcional()
  bulto?: BultoDto | null;

  // Con control de vencimiento (HU-02-39): si entra, a qué lotes; si sale, de cuál.
  @LotesOpcionales()
  lotes?: LoteDto[] | null;

  @LoteElegido()
  loteId?: string | null;
}

// Lo que tienen en común el ajuste de un producto y el de varios.
class DatosAjusteDto {
  @IsUUID(undefined, { message: 'Elegí una sucursal' })
  sucursalId: string;

  @IsIn(OPERACIONES, { message: 'Elegí si sumás, restás o fijás la cantidad' })
  operacion: Operacion;

  @IsIn(MOTIVOS_AJUSTE, { message: 'Elegí el motivo' })
  motivo: MotivoAjuste;

  @Transform(vacioANull)
  @SiTieneValor()
  @IsString({ message: 'La observación no es válida' })
  @MaxLength(300, {
    message: 'La observación puede tener hasta 300 caracteres',
  })
  observacion?: string | null;
}

export class AjustarStockDto extends DatosAjusteDto {
  @IsUUID(undefined, { message: 'El producto elegido no es válido' })
  productoId: string;

  @Cantidad()
  cantidad: number;

  @StockActual()
  stockActual: number;

  @BultoOpcional()
  bulto?: BultoDto | null;

  // Con control de vencimiento (HU-02-39): si entra, a qué lotes; si sale, de cuál.
  @LotesOpcionales()
  lotes?: LoteDto[] | null;

  @LoteElegido()
  loteId?: string | null;
}

// La misma operación y el mismo motivo para todos (HU-02-20).
export class AjustarVariosDto extends DatosAjusteDto {
  @IsArray({ message: 'Agregá al menos un producto' })
  @ArrayNotEmpty({ message: 'Agregá al menos un producto' })
  @ArrayMaxSize(200, { message: 'Podés ajustar hasta 200 productos a la vez' })
  @ArrayUnique((p?: CantidadAjustadaDto) => p?.productoId, {
    message: 'Hay un producto repetido',
  })
  @ValidateNested({ each: true })
  @Type(() => CantidadAjustadaDto)
  productos: CantidadAjustadaDto[];
}

// Lo que se escaneó para ajustar en esa sucursal.
export class ProductoPorCodigoDto extends BuscarCodigoDto {
  @IsUUID(undefined, { message: 'Elegí una sucursal' })
  sucursalId: string;
}

// Para elegir qué sacar de esa sucursal, sin lector.
export class BuscarParaMoverDto {
  @IsUUID(undefined, { message: 'Elegí una sucursal' })
  sucursalId: string;

  // Nombre, SKU o código de barras.
  @Filtro()
  @IsString({ message: 'La búsqueda no es válida' })
  @MaxLength(100, {
    message: 'La búsqueda no puede superar los 100 caracteres',
  })
  buscar?: string | null;
}
