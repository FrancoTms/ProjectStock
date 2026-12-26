import { IsIn } from 'class-validator';
import {
  Filtro,
  FiltrosDeListadoDto,
} from '../../productos/dto/filtros-de-listado.dto.js';
import { type Nivel, NIVELES } from '../niveles.js';

const ORDENES = ['nombre', 'ubicacion'] as const;

export class ConsultarStockDto extends FiltrosDeListadoDto {
  @Filtro()
  @IsIn(NIVELES, { message: 'El estado no es válido' })
  estado?: Nivel | null;

  // Por ubicación solo si se ve una sucursal: con varias, cada una tiene la suya.
  @Filtro()
  @IsIn(ORDENES, { message: 'El orden no es válido' })
  orden?: (typeof ORDENES)[number] | null;
}
