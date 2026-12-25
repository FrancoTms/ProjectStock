import { IsIn, IsString, IsUUID, MaxLength } from 'class-validator';
import { Dia } from '../../auditoria/dto/listar-actividad.dto.js';
import { TipoMovimiento } from '../../generated/prisma/client.js';
import {
  Filtro,
  PaginaDto,
} from '../../productos/dto/filtros-de-listado.dto.js';

export class FiltrosHistorialDto extends PaginaDto {
  // Nombre, SKU o código de barras.
  @Filtro()
  @IsString({ message: 'La búsqueda no es válida' })
  @MaxLength(100, {
    message: 'La búsqueda no puede superar los 100 caracteres',
  })
  buscar?: string | null;

  // Uno solo. Si agrupa variantes, los de todas.
  @Filtro()
  @IsUUID(undefined, { message: 'El producto no es válido' })
  producto?: string | null;

  // Sin indicar, la elegida en la barra superior o, con "todas", cada una.
  @Filtro()
  @IsUUID(undefined, { message: 'La sucursal no es válida' })
  sucursal?: string | null;

  @Filtro()
  @IsIn(Object.values(TipoMovimiento), { message: 'El tipo no es válido' })
  tipo?: TipoMovimiento | null;

  @Filtro()
  @IsUUID(undefined, { message: 'El usuario no es válido' })
  usuario?: string | null;

  @Dia()
  desde?: string | null;

  @Dia()
  hasta?: string | null;
}
