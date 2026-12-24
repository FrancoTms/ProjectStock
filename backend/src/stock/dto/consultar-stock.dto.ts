import { IsIn } from 'class-validator';
import {
  Filtro,
  FiltrosDeListadoDto,
} from '../../productos/dto/filtros-de-listado.dto.js';
import { type Nivel, NIVELES } from '../niveles.js';

export class ConsultarStockDto extends FiltrosDeListadoDto {
  @Filtro()
  @IsIn(NIVELES, { message: 'El estado no es válido' })
  estado?: Nivel | null;
}
