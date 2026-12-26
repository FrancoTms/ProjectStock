import { IsIn } from 'class-validator';

const FORMATOS = ['xlsx', 'csv'] as const;

export class ExportarEmpresaDto {
  @IsIn(FORMATOS, { message: 'El formato no es válido: elegí Excel o CSV' })
  formato: (typeof FORMATOS)[number] = 'xlsx';
}
