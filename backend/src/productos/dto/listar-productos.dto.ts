import { IsIn, IsUUID } from 'class-validator';
import { Filtro, FiltrosDeListadoDto } from './filtros-de-listado.dto.js';

const ESTADOS = ['activos', 'inactivos', 'todos'] as const;
// Bajo y crítico, como en el inventario (src/stock/niveles.ts).
const NIVELES_STOCK = ['con', 'sin', 'bajo', 'critico'] as const;
const ORDENES = ['nombre', 'precio', 'stock', 'ubicacion'] as const;
const DIRECCIONES = ['asc', 'desc'] as const;

export type Orden = (typeof ORDENES)[number];

export class ListarProductosDto extends FiltrosDeListadoDto {
  @Filtro()
  @IsUUID(undefined, { message: 'La marca no es válida' })
  marca?: string | null;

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
