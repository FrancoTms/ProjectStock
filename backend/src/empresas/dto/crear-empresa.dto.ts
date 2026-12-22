import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { recortar } from '../../auth/dto/recortar.js';
import { normalizarCodigoPlan } from '../../planes/dto/normalizar-codigo-plan.js';

export class CrearEmpresaDto {
  @Transform(recortar)
  @IsString({ message: 'El nombre de la empresa es obligatorio' })
  @IsNotEmpty({ message: 'El nombre de la empresa es obligatorio' })
  @MaxLength(100, {
    message: 'El nombre de la empresa no puede superar los 100 caracteres',
  })
  nombre: string;

  @Transform(normalizarCodigoPlan)
  @IsString({ message: 'Elegí un plan' })
  @IsNotEmpty({ message: 'Elegí un plan' })
  plan: string;
}
