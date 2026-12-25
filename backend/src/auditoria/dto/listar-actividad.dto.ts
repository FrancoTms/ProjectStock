import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsIn, IsISO8601, IsOptional, IsUUID, Matches } from 'class-validator';
import { vacioANull } from '../../auth/dto/opcionales.js';
import { ACCIONES, MODULOS, type Accion, type Modulo } from '../acciones.js';

// Un filtro vacío es lo mismo que no filtrar.
const Filtro = () => applyDecorators(Transform(vacioANull), IsOptional());

// Un día sin hora, en la zona horaria de la empresa: "2027-01-31".
export const Dia = () => {
  const message = 'La fecha no es válida';
  return applyDecorators(
    Filtro(),
    Matches(/^\d{4}-\d{2}-\d{2}$/, { message }),
    IsISO8601({ strict: true }, { message }),
  );
};

export class ListarActividadDto {
  @Filtro()
  @IsUUID(undefined, { message: 'El usuario no es válido' })
  usuario?: string | null;

  @Dia()
  desde?: string | null;

  @Dia()
  hasta?: string | null;

  @Filtro()
  @IsIn(Object.keys(MODULOS), { message: 'El módulo no es válido' })
  modulo?: Modulo | null;

  @Filtro()
  @IsIn(Object.keys(ACCIONES), { message: 'La acción no es válida' })
  accion?: Accion | null;

  // Último registro que ya se muestra: se traen los anteriores a ese.
  @Filtro()
  @IsUUID(undefined, { message: 'El registro no es válido' })
  antesDe?: string | null;
}
