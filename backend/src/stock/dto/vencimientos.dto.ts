import { IsIn } from 'class-validator';
import {
  Filtro,
  FiltrosDeListadoDto,
} from '../../productos/dto/filtros-de-listado.dto.js';

export const ESTADOS_VENCIMIENTO = ['VENCIDO', 'POR_VENCER'] as const;

export type EstadoVencimiento = (typeof ESTADOS_VENCIMIENTO)[number];

// La búsqueda encuentra también el código del lote.
export class FiltrosVencimientosDto extends FiltrosDeListadoDto {
  @Filtro()
  @IsIn(ESTADOS_VENCIMIENTO, { message: 'El estado no es válido' })
  estado?: EstadoVencimiento | null;
}
