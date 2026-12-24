import { IsIn } from 'class-validator';
import { Filtro, FiltrosDeListadoDto } from './filtros-de-listado.dto.js';

const ESTADOS = ['activos', 'inactivos', 'todos'] as const;
// Los demás niveles (bajo y crítico) necesitan el stock mínimo (HU-02-35).
const NIVELES_STOCK = ['con', 'sin'] as const;
const ORDENES = ['nombre', 'precio', 'stock'] as const;
const DIRECCIONES = ['asc', 'desc'] as const;

export type Orden = (typeof ORDENES)[number];

export class ListarProductosDto extends FiltrosDeListadoDto {
  // Sin indicar, solo los activos.
  @Filtro()
  @IsIn(ESTADOS, { message: 'El estado no es válido' })
  estado?: (typeof ESTADOS)[number] | null;

  @Filtro()
  @IsIn(NIVELES_STOCK, { message: 'El nivel de stock no es válido' })
  stock?: (typeof NIVELES_STOCK)[number] | null;

  @Filtro()
  @IsIn(ORDENES, { message: 'El orden no es válido' })
  orden?: Orden | null;

  @Filtro()
  @IsIn(DIRECCIONES, { message: 'La dirección del orden no es válida' })
  direccion?: (typeof DIRECCIONES)[number] | null;
}
