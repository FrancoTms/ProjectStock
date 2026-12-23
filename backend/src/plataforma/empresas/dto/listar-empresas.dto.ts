import { Transform } from 'class-transformer';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { vacioANull } from '../../../auth/dto/opcionales.js';
import { EstadoNegocio } from '../../../generated/prisma/enums.js';

// Para los códigos (estado y plan): sin espacios, en mayúsculas y "" = sin filtro.
const codigo = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const limpio = value.trim().toUpperCase();
  return limpio === '' ? null : limpio;
};

export class ListarEmpresasDto {
  @IsOptional()
  @Transform(vacioANull)
  @IsString()
  @MaxLength(100)
  buscar?: string | null;

  @IsOptional()
  @Transform(codigo)
  @IsEnum(EstadoNegocio, { message: 'Estado inválido' })
  estado?: EstadoNegocio | null;

  @IsOptional()
  @Transform(codigo)
  @IsString()
  plan?: string | null;
}
