import { IsNotEmpty, IsString } from 'class-validator';

export class VerificacionDto {
  @IsString({ message: 'El enlace es obligatorio' })
  @IsNotEmpty({ message: 'El enlace es obligatorio' })
  token: string;
}
