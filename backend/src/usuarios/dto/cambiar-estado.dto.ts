import { IsBoolean } from 'class-validator';

export class CambiarEstadoDto {
  @IsBoolean({ message: 'Indicá si el usuario queda activo' })
  activo: boolean;
}
