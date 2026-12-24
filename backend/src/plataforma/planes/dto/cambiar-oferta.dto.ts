import { IsBoolean } from 'class-validator';

export class CambiarOfertaDto {
  @IsBoolean({ message: 'Indicá si el plan se ofrece' })
  activo: boolean;
}
