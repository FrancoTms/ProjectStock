import { IsIn, IsInt, Max, Min, ValidateIf } from 'class-validator';
import { ReglaStockNegativo } from '../../generated/prisma/enums.js';

// Las mismas opciones que ofrece la pantalla (frontend/src/lib/preferencias.ts).
export const MONEDAS = [
  'ARS',
  'BOB',
  'BRL',
  'CLP',
  'COP',
  'EUR',
  'MXN',
  'PEN',
  'PYG',
  'USD',
  'UYU',
] as const;

export const ZONAS_HORARIAS = [
  'America/Argentina/Buenos_Aires',
  'America/La_Paz',
  'America/Sao_Paulo',
  'America/Santiago',
  'America/Bogota',
  'America/Guayaquil',
  'Europe/Madrid',
  'America/New_York',
  'America/Mexico_City',
  'America/Asuncion',
  'America/Lima',
  'America/Montevideo',
] as const;

const DIAS_DE_AVISO =
  'Los días de anticipación tienen que ser un número entero entre 1 y 365';

// Se puede mandar solo la que cambia, pero ninguna puede quedar vacía.
const SiViene = () => ValidateIf((_, valor) => valor !== undefined);

export class EditarPreferenciasDto {
  @SiViene()
  @IsIn(MONEDAS, { message: 'Elegí una moneda de la lista' })
  moneda?: (typeof MONEDAS)[number];

  @SiViene()
  @IsIn(ZONAS_HORARIAS, { message: 'Elegí una zona horaria de la lista' })
  zonaHoraria?: (typeof ZONAS_HORARIAS)[number];

  @SiViene()
  @IsIn(Object.values(ReglaStockNegativo), {
    message: 'Elegí qué hacer cuando no hay stock suficiente',
  })
  stockNegativo?: ReglaStockNegativo;

  // Con cuánta anticipación se avisa que un lote está por vencer (HU-02-40).
  @SiViene()
  @IsInt({ message: DIAS_DE_AVISO })
  @Min(1, { message: DIAS_DE_AVISO })
  @Max(365, { message: DIAS_DE_AVISO })
  diasAvisoVencimiento?: number;
}
