import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsString, Matches, ValidateIf } from 'class-validator';
import { recortar } from './recortar.js';

// Para datos opcionales que se pueden borrar: un texto vacío llega como null.
export const vacioANull = ({ value }: { value: unknown }) => {
  const recortado = recortar({ value });
  return recortado === '' ? null : recortado;
};

// Valida solo si trae un valor; null borra el dato.
export const SiTieneValor = () =>
  ValidateIf((_, valor) => valor !== null && valor !== undefined);

export const TelefonoOpcional = () =>
  applyDecorators(
    Transform(vacioANull),
    SiTieneValor(),
    IsString({ message: 'El teléfono no es válido' }),
    Matches(/^\+?[\d\s()-]{6,30}$/, {
      message:
        'El teléfono solo puede tener números, espacios, +, - y paréntesis',
    }),
  );
