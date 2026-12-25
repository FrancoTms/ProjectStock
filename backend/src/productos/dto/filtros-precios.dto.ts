import { Dia } from '../../auditoria/dto/listar-actividad.dto.js';
import { PaginaDto } from './filtros-de-listado.dto.js';

export class FiltrosPreciosDto extends PaginaDto {
  @Dia()
  desde?: string | null;

  @Dia()
  hasta?: string | null;
}
