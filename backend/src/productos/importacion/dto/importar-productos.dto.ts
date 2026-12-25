import { IsIn, IsNotEmpty, IsString, IsUUID } from 'class-validator';
import { Filtro } from '../../dto/filtros-de-listado.dto.js';

// Qué se hace con los que ya están, por su SKU o por un código de barras.
const EXISTENTES = ['actualizar', 'omitir'] as const;

export type Existentes = (typeof EXISTENTES)[number];

export class RevisarImportacionDto {
  @IsIn(EXISTENTES, {
    message: 'Elegí si los productos que ya existen se actualizan o se omiten',
  })
  existentes: Existentes;

  // Dónde se carga el stock inicial. Vacía = no se carga.
  @Filtro()
  @IsUUID(undefined, { message: 'Elegí una sucursal' })
  sucursalId?: string | null;
}

export class ImportarProductosDto extends RevisarImportacionDto {
  // La de la revisión que se está confirmando.
  @IsString({ message: 'Revisá el archivo antes de importarlo' })
  @IsNotEmpty({ message: 'Revisá el archivo antes de importarlo' })
  huella: string;
}
