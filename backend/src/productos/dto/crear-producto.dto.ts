import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { SiTieneValor, vacioANull } from '../../auth/dto/opcionales.js';
import { recortar } from '../../auth/dto/recortar.js';
import type { UnidadMedida } from '../../generated/prisma/client.js';
import { UNIDADES } from '../unidades.js';

// Las alícuotas de IVA que existen en Argentina.
const ALICUOTAS_IVA = [0, 2.5, 5, 10.5, 21, 27];

const Importe = (que: string) => {
  const message = `El ${que} tiene que ser un número desde 0, con hasta dos decimales`;
  return applyDecorators(
    IsNumber({ maxDecimalPlaces: 2 }, { message }),
    Min(0, { message }),
    Max(9_999_999_999, { message: `El ${que} es demasiado alto` }),
  );
};

// Lo obligatorio es el nombre, la unidad y el precio de venta. Un dato opcional
// vacío queda sin cargar.
export class CrearProductoDto {
  @Transform(recortar)
  @IsString({ message: 'El nombre del producto es obligatorio' })
  @IsNotEmpty({ message: 'El nombre del producto es obligatorio' })
  @MaxLength(150, { message: 'El nombre no puede superar los 150 caracteres' })
  nombre: string;

  @IsIn(UNIDADES, { message: 'Elegí la unidad de medida' })
  unidadMedida: UnidadMedida;

  @Importe('precio de venta')
  precioVenta: number;

  // Vacío = lo genera el sistema.
  @Transform(vacioANull)
  @SiTieneValor()
  @IsString({ message: 'El SKU no es válido' })
  @MaxLength(50, { message: 'El SKU no puede superar los 50 caracteres' })
  sku?: string | null;

  @Transform(vacioANull)
  @SiTieneValor()
  @IsString({ message: 'El código de barras no es válido' })
  @MaxLength(50, {
    message: 'El código de barras no puede superar los 50 caracteres',
  })
  @Matches(/^\S+$/, { message: 'El código de barras no puede tener espacios' })
  codigoBarras?: string | null;

  @Transform(vacioANull)
  @SiTieneValor()
  @IsString({ message: 'La descripción no es válida' })
  @MaxLength(1000, {
    message: 'La descripción no puede superar los 1000 caracteres',
  })
  descripcion?: string | null;

  // Solo con el permiso costos.ver.
  @SiTieneValor()
  @Importe('costo')
  precioCosto?: number | null;

  @SiTieneValor()
  @IsIn(ALICUOTAS_IVA, { message: 'Elegí una alícuota de IVA de la lista' })
  alicuotaIva?: number | null;
}
