import { IsIn } from 'class-validator';
import { ListarProductosDto } from './listar-productos.dto.js';

const FORMATOS = ['xlsx', 'csv'] as const;

export type FormatoExportacion = (typeof FORMATOS)[number];

// Los mismos filtros que el listado. La página no se usa: van todos.
export class ExportarProductosDto extends ListarProductosDto {
  @IsIn(FORMATOS, { message: 'El formato no es válido: elegí Excel o CSV' })
  formato: FormatoExportacion = 'xlsx';
}
