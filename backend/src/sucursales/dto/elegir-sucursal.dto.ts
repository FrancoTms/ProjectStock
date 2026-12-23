import { IsUUID, ValidateIf } from 'class-validator';

export class ElegirSucursalDto {
  // null = todas las sucursales (solo Dueño y administradores).
  @ValidateIf((_, valor) => valor !== null)
  @IsUUID('all', { message: 'Elegí una sucursal válida' })
  sucursalId!: string | null;
}
