import { applyDecorators } from '@nestjs/common';
import { Transform, Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { vacioANull } from '../../auth/dto/opcionales.js';

// Un filtro vacío es lo mismo que no filtrar.
export const Filtro = () =>
  applyDecorators(Transform(vacioANull), IsOptional());

export class PaginaDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'La página no es válida' })
  @Min(1, { message: 'La página no es válida' })
  @Max(1_000_000, { message: 'La página no es válida' })
  pagina?: number;
}

// Los que comparten el listado de productos y el inventario.
export class FiltrosDeListadoDto extends PaginaDto {
  // Nombre, SKU o código de barras.
  @Filtro()
  @IsString({ message: 'La búsqueda no es válida' })
  @MaxLength(100, {
    message: 'La búsqueda no puede superar los 100 caracteres',
  })
  buscar?: string | null;

  // Una principal incluye los productos de sus subcategorías.
  @Filtro()
  @IsUUID(undefined, { message: 'La categoría no es válida' })
  categoria?: string | null;
}
