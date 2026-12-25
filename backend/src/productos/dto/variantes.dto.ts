import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsNotEmpty,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { SiTieneValor } from '../../auth/dto/opcionales.js';
import { CodigosBarrasOpcionales, Importe, SkuOpcional } from './campos.js';

// Los mismos topes están en frontend/src/lib/variantes.ts.
const MAX_ATRIBUTOS = 3;
const MAX_VARIANTES = 200;

const ATRIBUTOS = `Definí entre 1 y ${MAX_ATRIBUTOS} atributos, por ejemplo talle y color`;
const COMBINACIONES = `Elegí entre 1 y ${MAX_VARIANTES} variantes`;
const VALOR = 'Cada variante necesita un valor en cada atributo';

// Los valores se unen con " / ": adentro de uno, la barra va sin espacios ("36/37").
const limpiar = (valor: unknown) =>
  typeof valor === 'string'
    ? valor
        .trim()
        .replace(/\s+/g, ' ')
        .replace(/ ?\/ ?/g, '/')
    : valor;
const limpiarLista = ({ value }: { value: unknown }) =>
  Array.isArray(value) ? value.map(limpiar) : value;

export class CombinacionDto {
  // Uno por atributo, en el mismo orden.
  @Transform(limpiarLista)
  @IsArray({ message: VALOR })
  @IsString({ each: true, message: VALOR })
  @IsNotEmpty({ each: true, message: VALOR })
  @MaxLength(50, {
    each: true,
    message: 'Cada valor puede tener hasta 50 caracteres',
  })
  valores: string[];

  @SkuOpcional()
  sku?: string | null;

  @CodigosBarrasOpcionales()
  codigosBarras?: string[];

  // Vacío = el del producto.
  @SiTieneValor()
  @Importe('precio de venta')
  precioVenta?: number | null;
}

export class VariantesDto {
  @Transform(limpiarLista)
  @IsArray({ message: ATRIBUTOS })
  @ArrayMinSize(1, { message: ATRIBUTOS })
  @ArrayMaxSize(MAX_ATRIBUTOS, { message: ATRIBUTOS })
  @IsString({ each: true, message: 'Ingresá el nombre de cada atributo' })
  @IsNotEmpty({ each: true, message: 'Ingresá el nombre de cada atributo' })
  @MaxLength(30, {
    each: true,
    message: 'El nombre de un atributo puede tener hasta 30 caracteres',
  })
  atributos: string[];

  // Solo las que eligió, no todas las posibles.
  @IsArray({ message: COMBINACIONES })
  @ArrayMinSize(1, { message: COMBINACIONES })
  @ArrayMaxSize(MAX_VARIANTES, { message: COMBINACIONES })
  @ValidateNested({ each: true })
  @Type(() => CombinacionDto)
  combinaciones: CombinacionDto[];
}
