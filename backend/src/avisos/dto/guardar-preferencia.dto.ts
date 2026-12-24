import { IsBoolean } from 'class-validator';

export class GuardarPreferenciaDto {
  @IsBoolean({ message: 'Indicá si querés el aviso dentro del sistema' })
  sistema: boolean;

  @IsBoolean({ message: 'Indicá si querés el aviso por correo' })
  correo: boolean;
}
