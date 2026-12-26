import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsNumber,
  IsUUID,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { FiltrosDeListadoDto } from '../../productos/dto/filtros-de-listado.dto.js';
import { BultoDto, BultoOpcional } from './bulto.dto.js';
import { LoteDto, LotesOpcionales } from './lotes.dto.js';

export class ListarCargaInicialDto extends FiltrosDeListadoDto {
  @IsUUID(undefined, { message: 'Elegí una sucursal' })
  sucursalId: string;
}

// Lo que ya está en 0 no se carga: queda sin movimientos, listo para cuando llegue.
const NO_VALIDA =
  'La cantidad tiene que ser un número mayor que 0, con hasta 3 decimales';

class CantidadInicialDto {
  @IsUUID(undefined, { message: 'Los productos elegidos no son válidos' })
  productoId: string;

  // Cuántos decimales acepta depende de la unidad de cada producto.
  @IsNumber({ maxDecimalPlaces: 3 }, { message: NO_VALIDA })
  @Min(0.001, { message: NO_VALIDA })
  @Max(999_999_999, { message: 'La cantidad es demasiado alta' })
  cantidad: number;

  @BultoOpcional()
  bulto?: BultoDto | null;

  // Con control de vencimiento (HU-02-39).
  @LotesOpcionales()
  lotes?: LoteDto[] | null;
}

export class CargarStockInicialDto {
  @IsUUID(undefined, { message: 'Elegí una sucursal' })
  sucursalId: string;

  @IsArray({ message: 'Ingresá la cantidad de al menos un producto' })
  @ArrayNotEmpty({ message: 'Ingresá la cantidad de al menos un producto' })
  @ArrayMaxSize(200, { message: 'Podés cargar hasta 200 productos a la vez' })
  @ArrayUnique((p?: CantidadInicialDto) => p?.productoId, {
    message: 'Hay un producto repetido',
  })
  @ValidateNested({ each: true })
  @Type(() => CantidadInicialDto)
  productos: CantidadInicialDto[];
}
