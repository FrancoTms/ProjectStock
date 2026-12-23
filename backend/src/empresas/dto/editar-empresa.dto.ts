import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { recortar } from '../../auth/dto/recortar.js';
import { normalizarEmail } from '../../auth/dto/normalizar-email.js';
import { EsCuit } from '../es-cuit.decorator.js';

export const CONDICIONES_IVA = [
  'RESPONSABLE_INSCRIPTO',
  'MONOTRIBUTO',
  'EXENTO',
] as const;

// Un texto vacío borra el dato.
const vacioANull = ({ value }: { value: unknown }) => {
  const recortado = recortar({ value });
  return recortado === '' ? null : recortado;
};
const siTieneValor = ValidateIf(
  (_, valor) => valor !== null && valor !== undefined,
);

// Solo el nombre es obligatorio. Razón social, CUIT y condición frente al IVA se
// exigirán para facturar (MOD-03).
export class EditarEmpresaDto {
  // Si viene, no puede quedar vacío.
  @ValidateIf((_, valor) => valor !== undefined)
  @Transform(recortar)
  @IsString({ message: 'El nombre de la empresa es obligatorio' })
  @IsNotEmpty({ message: 'El nombre de la empresa es obligatorio' })
  @MaxLength(100, {
    message: 'El nombre de la empresa no puede superar los 100 caracteres',
  })
  nombre?: string;

  @Transform(vacioANull)
  @siTieneValor
  @IsString({ message: 'La razón social no es válida' })
  @MaxLength(150, {
    message: 'La razón social no puede superar los 150 caracteres',
  })
  razonSocial?: string | null;

  @Transform(vacioANull)
  @siTieneValor
  @EsCuit()
  cuit?: string | null;

  @Transform(vacioANull)
  @siTieneValor
  @IsIn(CONDICIONES_IVA, { message: 'Elegí una condición frente al IVA' })
  condicionIva?: (typeof CONDICIONES_IVA)[number] | null;

  @Transform((p) => {
    const valor = vacioANull(p);
    return typeof valor === 'string'
      ? normalizarEmail({ value: valor })
      : valor;
  })
  @siTieneValor
  @IsEmail({}, { message: 'El correo no es válido' })
  @MaxLength(191, { message: 'El correo es demasiado largo' })
  email?: string | null;

  @Transform(vacioANull)
  @siTieneValor
  @IsString({ message: 'El teléfono no es válido' })
  @Matches(/^\+?[\d\s()-]{6,30}$/, {
    message:
      'El teléfono solo puede tener números, espacios, +, - y paréntesis',
  })
  telefono?: string | null;
}
