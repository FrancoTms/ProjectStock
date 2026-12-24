import { Transform } from 'class-transformer';
import {
  IsISO8601,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { vacioANull } from '../../../auth/dto/opcionales.js';

const MENSAJE = 'Indicá hasta qué fecha queda pago el plan';

export class RegistrarPagoDto {
  // Último día cubierto, sin hora: "2027-01-31".
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: MENSAJE })
  @IsISO8601({ strict: true }, { message: MENSAJE })
  hasta: string;

  // Medio de pago, comprobante o lo que sirva para identificarlo.
  @Transform(vacioANull)
  @IsOptional()
  @IsString({ message: 'El detalle no es válido' })
  @MaxLength(300, { message: 'El detalle puede tener hasta 300 caracteres' })
  detalle?: string | null;
}
