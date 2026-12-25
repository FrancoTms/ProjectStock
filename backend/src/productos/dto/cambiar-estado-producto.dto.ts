import { IsBoolean, IsOptional } from 'class-validator';

export class CambiarEstadoProductoDto {
  @IsBoolean({ message: 'Indicá si el producto queda activo' })
  activo!: boolean;

  // Para desactivar uno que todavía tiene stock: ya se vio cuánto queda.
  @IsOptional()
  @IsBoolean({ message: 'Indicá si se desactiva aunque tenga stock' })
  aunqueTengaStock?: boolean;
}
