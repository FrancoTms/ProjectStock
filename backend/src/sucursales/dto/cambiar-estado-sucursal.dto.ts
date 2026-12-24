import { IsBoolean } from 'class-validator';

export class CambiarEstadoSucursalDto {
  @IsBoolean({ message: 'Indicá si la sucursal queda activa' })
  activa!: boolean;
}
