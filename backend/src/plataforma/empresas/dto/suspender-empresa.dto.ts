import { Transform } from 'class-transformer';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class SuspenderEmpresaDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString({ message: 'Indicá el motivo de la suspensión' })
  @MinLength(3, { message: 'Indicá el motivo de la suspensión' })
  @MaxLength(300, { message: 'El motivo puede tener hasta 300 caracteres' })
  motivo: string;
}
