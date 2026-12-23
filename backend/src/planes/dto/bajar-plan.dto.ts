import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';
import { normalizarCodigoPlan } from './normalizar-codigo-plan.js';

export class BajarPlanDto {
  @Transform(normalizarCodigoPlan)
  @IsString({ message: 'Elegí un plan' })
  @IsNotEmpty({ message: 'Elegí un plan' })
  plan: string;

  // Cuentas que se conservan además de la del Dueño; las demás se desactivan.
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsUUID('all', { each: true })
  usuarios?: string[];

  // Sucursales que se siguen operando además de la principal; las demás
  // quedan solo para consulta.
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsUUID('all', { each: true })
  sucursales?: string[];
}
