import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString } from 'class-validator';
import { normalizarCodigoPlan } from './normalizar-codigo-plan.js';

export class ElegirPlanDto {
  @Transform(normalizarCodigoPlan)
  @IsString({ message: 'Elegí un plan' })
  @IsNotEmpty({ message: 'Elegí un plan' })
  plan: string;
}
