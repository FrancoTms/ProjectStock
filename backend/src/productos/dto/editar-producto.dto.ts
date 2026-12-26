import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsISO8601,
  IsOptional,
  IsUUID,
  ValidateNested,
} from 'class-validator';
import { SiTieneValor } from '../../auth/dto/opcionales.js';
import { CodigosBarrasOpcionales, Importe, SkuOpcional } from './campos.js';
import { DatosProductoDto } from './crear-producto.dto.js';

// Lo propio de una variante que ya existe. Sus valores (talle, color) no cambian.
export class VarianteEditadaDto {
  @IsUUID(undefined, { message: 'Las variantes no son válidas' })
  id: string;

  @SkuOpcional()
  sku?: string | null;

  @CodigosBarrasOpcionales()
  codigosBarras?: string[];

  // null = el del producto.
  @SiTieneValor()
  @Importe('precio de venta')
  precioVenta?: number | null;
}

// Un dato opcional que no viene queda como estaba; null lo borra, salvo el SKU, que se
// vuelve a generar. Los códigos de barras que vienen reemplazan a los que tenía.
export class EditarProductoDto extends DatosProductoDto {
  // Todas las del producto, o nada para no cambiarlas.
  @IsOptional()
  @IsArray({ message: 'Las variantes no son válidas' })
  @ValidateNested({ each: true })
  @Type(() => VarianteEditadaDto)
  variantes?: VarianteEditadaDto[] | null;

  // Para dejar de controlar el vencimiento de uno que tiene lotes con stock: ya se
  // advirtió que se pierden.
  @IsOptional()
  @IsBoolean({ message: 'Indicá si se guarda aunque se pierdan los lotes' })
  aunquePierdaLotes?: boolean;

  // La que traía el producto al abrirlo: si otra persona lo cambió en el medio, no se
  // pisa su cambio.
  @IsISO8601({}, { message: 'Falta la versión del producto' })
  actualizadoEn: string;
}
