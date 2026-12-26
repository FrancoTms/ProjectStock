import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { SiTieneValor, vacioANull } from '../../auth/dto/opcionales.js';
import {
  AlcanceRecuento,
  EstadoRecuento,
} from '../../generated/prisma/client.js';
import {
  Filtro,
  PaginaDto,
} from '../../productos/dto/filtros-de-listado.dto.js';
import { Cantidad } from './ajustar-stock.dto.js';

export class IniciarRecuentoDto {
  @IsUUID(undefined, { message: 'Elegí una sucursal' })
  sucursalId: string;

  @IsIn(Object.values(AlcanceRecuento), { message: 'Elegí qué vas a contar' })
  alcance: AlcanceRecuento;

  // Incluye los productos de sus subcategorías.
  @ValidateIf((dto: IniciarRecuentoDto) => dto.alcance === 'CATEGORIA')
  @IsUUID(undefined, { message: 'Elegí la categoría' })
  categoriaId?: string;

  @ValidateIf((dto: IniciarRecuentoDto) => dto.alcance === 'SELECCION')
  @IsArray({ message: 'Agregá al menos un producto' })
  @ArrayNotEmpty({ message: 'Agregá al menos un producto' })
  @ArrayMaxSize(500, { message: 'Podés elegir hasta 500 productos' })
  @ArrayUnique({ message: 'Hay un producto repetido' })
  @IsUUID(undefined, {
    each: true,
    message: 'Alguno de los productos elegidos no es válido',
  })
  productoIds?: string[];

  @IsOptional()
  @IsBoolean({ message: 'Indicá si se oculta la cantidad del sistema' })
  ocultarStock?: boolean;

  @Transform(vacioANull)
  @SiTieneValor()
  @IsString({ message: 'La observación no es válida' })
  @MaxLength(300, {
    message: 'La observación puede tener hasta 300 caracteres',
  })
  observacion?: string | null;
}

export class ListarRecuentosDto extends PaginaDto {
  @Filtro()
  @IsIn(Object.values(EstadoRecuento), { message: 'El estado no es válido' })
  estado?: EstadoRecuento | null;
}

// Para elegir qué contar.
export class BuscarParaContarDto {
  // Nombre, SKU o código de barras.
  @Filtro()
  @IsString({ message: 'La búsqueda no es válida' })
  @MaxLength(100, {
    message: 'La búsqueda no puede superar los 100 caracteres',
  })
  buscar?: string | null;
}

export const AVANCES = [
  'SIN_CONTAR',
  'CONTADOS',
  'CON_DIFERENCIA',
  // Los que se corrigieron a mano después de contarlos.
  'AJUSTADOS',
] as const;

const ORDENES = ['nombre', 'ubicacion'] as const;

export class ListarAContarDto extends PaginaDto {
  @Filtro()
  @IsString({ message: 'La búsqueda no es válida' })
  @MaxLength(100, {
    message: 'La búsqueda no puede superar los 100 caracteres',
  })
  buscar?: string | null;

  @Filtro()
  @IsIn(AVANCES, { message: 'El filtro no es válido' })
  avance?: (typeof AVANCES)[number] | null;

  // Por ubicación, para contar recorriendo el depósito (HU-02-43).
  @Filtro()
  @IsIn(ORDENES, { message: 'El orden no es válido' })
  orden?: (typeof ORDENES)[number] | null;
}

export class ContarDto {
  // null = borrar lo contado.
  @ValidateIf((_, valor) => valor !== null)
  @Cantidad()
  cantidad: number | null;

  // Lo que se veía contado; null = nada. Si ya no es eso, lo contó otra persona.
  @ValidateIf((_, valor) => valor !== null)
  @Cantidad()
  anterior: number | null;
}

export class FinalizarRecuentoDto {
  // Ya se vio cuáles faltan y se finaliza igual.
  @IsOptional()
  @IsBoolean({ message: 'La confirmación no es válida' })
  aunqueFalten?: boolean;
}

// Lo que se estaba revisando.
class RevisionDto {
  // Cuándo se había finalizado: si se volvió a contar, ya no es el que se vio.
  @IsISO8601({ strict: true }, { message: 'Falta qué recuento se revisó' })
  finalizadoEn: string;
}

export class AprobarRecuentoDto extends RevisionDto {
  // Ya se vio cuáles se corrigieron a mano después de contarlos y se aprueba igual.
  @IsOptional()
  @IsBoolean({ message: 'La confirmación no es válida' })
  aunqueAjustados?: boolean;
}

export class RecontarDto extends RevisionDto {
  @IsArray({ message: 'Elegí al menos un producto' })
  @ArrayNotEmpty({ message: 'Elegí al menos un producto' })
  @ArrayMaxSize(500, { message: 'Podés elegir hasta 500 productos' })
  @ArrayUnique({ message: 'Hay un producto repetido' })
  @IsUUID(undefined, {
    each: true,
    message: 'Alguno de los productos elegidos no es válido',
  })
  productoIds: string[];
}
