import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { SiTieneValor, vacioANull } from '../../auth/dto/opcionales.js';
import { recortar } from '../../auth/dto/recortar.js';
import { MarcaOpcional } from '../../marcas/dto/marca.dto.js';
import type { UnidadMedida } from '../../generated/prisma/client.js';
import { UNIDADES } from '../unidades.js';
import { CodigosBarrasOpcionales, Importe, SkuOpcional } from './campos.js';
import { VariantesDto } from './variantes.dto.js';

// Las alícuotas de IVA que existen en Argentina.
export const ALICUOTAS_IVA = [0, 2.5, 5, 10.5, 21, 27];

// Lo que se valida igual en el alta y en la edición. Lo obligatorio es el nombre, la
// unidad y el precio de venta. Un dato opcional vacío queda sin cargar.
export class DatosProductoDto {
  @Transform(recortar)
  @IsString({ message: 'El nombre del producto es obligatorio' })
  @IsNotEmpty({ message: 'El nombre del producto es obligatorio' })
  @MaxLength(150, { message: 'El nombre no puede superar los 150 caracteres' })
  nombre: string;

  @IsIn(UNIDADES, { message: 'Elegí la unidad de medida' })
  unidadMedida: UnidadMedida;

  @Importe('precio de venta')
  precioVenta: number;

  @SkuOpcional()
  sku?: string | null;

  // Con variantes no van: cada una lleva los suyos.
  @CodigosBarrasOpcionales()
  codigosBarras?: string[];

  @Transform(vacioANull)
  @SiTieneValor()
  @IsString({ message: 'La descripción no es válida' })
  @MaxLength(1000, {
    message: 'La descripción no puede superar los 1000 caracteres',
  })
  descripcion?: string | null;

  @Transform(vacioANull)
  @SiTieneValor()
  @IsUUID(undefined, { message: 'Elegí una categoría de la lista' })
  categoriaId?: string | null;

  // El nombre: si todavía no existe, se crea al guardar (HU-02-07).
  @MarcaOpcional()
  marca?: string | null;

  // Con IVA incluido, como el precio. Solo con el permiso costos.ver.
  @SiTieneValor()
  @Importe('costo')
  precioCosto?: number | null;

  @SiTieneValor()
  @IsIn(ALICUOTAS_IVA, { message: 'Elegí una alícuota de IVA de la lista' })
  alicuotaIva?: number | null;

  // Su stock se lleva por lote, con fecha de vencimiento (HU-02-39).
  @IsOptional()
  @IsBoolean({ message: 'Indicá si el producto lleva control de vencimiento' })
  controlaVencimiento?: boolean;

  // Para guardar un precio que queda por debajo del costo: ya se advirtió.
  @IsOptional()
  @IsBoolean({ message: 'Indicá si se guarda aunque quede bajo el costo' })
  aunqueBajoCosto?: boolean;
}

export class CrearProductoDto extends DatosProductoDto {
  // Talles, colores u otras (HU-02-17). Sin esto es un producto simple.
  @SiTieneValor()
  @IsObject({ message: 'Las variantes no son válidas' })
  @ValidateNested()
  @Type(() => VariantesDto)
  variantes?: VariantesDto | null;
}
