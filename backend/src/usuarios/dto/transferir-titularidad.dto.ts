import { IsNotEmpty, IsString } from 'class-validator';

export class TransferirTitularidadDto {
  @IsString({ message: 'La contraseña actual es obligatoria' })
  @IsNotEmpty({ message: 'La contraseña actual es obligatoria' })
  password: string;
}
