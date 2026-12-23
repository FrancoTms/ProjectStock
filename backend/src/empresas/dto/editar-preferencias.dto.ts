import { IsIn, ValidateIf } from 'class-validator';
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
}
