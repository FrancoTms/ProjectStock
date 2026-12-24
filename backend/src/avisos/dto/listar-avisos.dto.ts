import { IsOptional, IsUUID } from 'class-validator';

export class ListarAvisosDto {
  // Último aviso que ya se muestra: se traen los anteriores a ese.
  @IsOptional()
  @IsUUID(undefined, { message: 'El aviso no es válido' })
  antesDe?: string;
}
