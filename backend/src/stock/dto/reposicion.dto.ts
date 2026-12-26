import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsNumber,
  IsPositive,
  IsUUID,
  Max,
  ValidateNested,
} from 'class-validator';
import { SiTieneValor } from '../../auth/dto/opcionales.js';
import { Filtro } from '../../productos/dto/filtros-de-listado.dto.js';
import { Cantidad, STOCK_MAXIMO } from './ajustar-stock.dto.js';

// Renglones de una lista. Para exportarla vuelve entera en el pedido, que no puede pasar
// los 100 KB.
export const MAXIMO_RENGLONES = 300;

export class FiltrosReposicionDto {
  // Una principal incluye los productos de sus subcategorías.
  @Filtro()
  @IsUUID(undefined, { message: 'La categoría no es válida' })
  categoria?: string | null;

  @Filtro()
  @IsUUID(undefined, { message: 'La marca no es válida' })
  marca?: string | null;
}

class DesdeOtraSucursalDto {
  @IsUUID(undefined, { message: 'La sucursal no es válida' })
  sucursalId: string;

  @IsNumber(
    { maxDecimalPlaces: 3 },
    { message: 'La cantidad tiene que ser un número, con hasta 3 decimales' },
  )
  @IsPositive({ message: 'La cantidad tiene que ser mayor que 0' })
  @Max(STOCK_MAXIMO, { message: 'La cantidad es demasiado alta' })
  cantidad: number;
}

class RenglonDto {
  @IsUUID(undefined, { message: 'El producto elegido no es válido' })
  productoId: string;

  // Para dónde es.
  @IsUUID(undefined, { message: 'La sucursal no es válida' })
  sucursalId: string;

  // Puede ser 0 si todo viene de otra sucursal.
  @Cantidad()
  comprar: number;

  @SiTieneValor()
  @IsArray({ message: 'Las transferencias no son válidas' })
  @ArrayMaxSize(200, { message: 'Hay demasiadas sucursales' })
  @ValidateNested({ each: true })
  @Type(() => DesdeOtraSucursalDto)
  traer?: DesdeOtraSucursalDto[] | null;
}

// La lista como quedó en la pantalla, en el mismo orden.
export class ExportarReposicionDto {
  @IsArray({ message: 'La lista no tiene productos' })
  @ArrayNotEmpty({ message: 'La lista no tiene productos' })
  @ArrayMaxSize(MAXIMO_RENGLONES, {
    message: `Podés exportar hasta ${MAXIMO_RENGLONES} productos a la vez`,
  })
  @ArrayUnique((r?: RenglonDto) => `${r?.productoId} ${r?.sucursalId}`, {
    message: 'Hay un producto repetido',
  })
  @ValidateNested({ each: true })
  @Type(() => RenglonDto)
  productos: RenglonDto[];
}
