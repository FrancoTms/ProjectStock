import { applyDecorators } from '@nestjs/common';
import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { vacioANull } from '../../auth/dto/opcionales.js';

const ESTADOS = ['activos', 'inactivos', 'todos'] as const;
// Los demás niveles (bajo y crítico) necesitan el stock mínimo (HU-02-35).
const NIVELES_STOCK = ['con', 'sin'] as const;
const ORDENES = ['nombre', 'precio', 'stock'] as const;
const DIRECCIONES = ['asc', 'desc'] as const;

export type Orden = (typeof ORDENES)[number];

// Un filtro vacío es lo mismo que no filtrar.
const Filtro = () => applyDecorators(Transform(vacioANull), IsOptional());

export class ListarProductosDto {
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

  // Sin indicar, solo los activos.
  @Filtro()
  @IsIn(ESTADOS, { message: 'El estado no es válido' })
  estado?: (typeof ESTADOS)[number] | null;

  @Filtro()
  @IsIn(NIVELES_STOCK, { message: 'El nivel de stock no es válido' })
  stock?: (typeof NIVELES_STOCK)[number] | null;

  @Filtro()
  @IsIn(ORDENES, { message: 'El orden no es válido' })
  orden?: Orden | null;

  @Filtro()
  @IsIn(DIRECCIONES, { message: 'La dirección del orden no es válida' })
  direccion?: (typeof DIRECCIONES)[number] | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'La página no es válida' })
  @Min(1, { message: 'La página no es válida' })
  @Max(1_000_000, { message: 'La página no es válida' })
  pagina?: number;
}
