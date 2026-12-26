import { IsIn, IsUUID } from 'class-validator';
import {
  Filtro,
  PaginaDto,
} from '../../productos/dto/filtros-de-listado.dto.js';

// Por qué un producto con stock no suma en el total.
export const MOTIVOS_APARTE = ['SIN_COSTO', 'NEGATIVO'] as const;

export type MotivoAparte = (typeof MOTIVOS_APARTE)[number];

export class FiltrosValorizacionDto extends PaginaDto {
  // Sin indicar, la elegida en la barra superior o, con "todas", cada una.
  @Filtro()
  @IsUUID(undefined, { message: 'La sucursal no es válida' })
  sucursal?: string | null;

  // Una principal incluye los productos de sus subcategorías.
  @Filtro()
  @IsUUID(undefined, { message: 'La categoría no es válida' })
  categoria?: string | null;

  @Filtro()
  @IsUUID(undefined, { message: 'La marca no es válida' })
  marca?: string | null;
}

export class ListarAparteDto extends FiltrosValorizacionDto {
  @IsIn(MOTIVOS_APARTE, { message: 'El listado no es válido' })
  motivo: MotivoAparte;
}
