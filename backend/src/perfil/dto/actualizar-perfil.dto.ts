import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { normalizarEmail } from '../../auth/dto/normalizar-email.js';
import { recortar } from '../../auth/dto/recortar.js';

// Con PATCH se manda solo lo que cambia: todos los campos son opcionales.
// Nombre y correo usan ValidateIf y no IsOptional, porque IsOptional también
// dejaría pasar un null y la base no lo acepta.
export class ActualizarPerfilDto {
  @ValidateIf((dto: ActualizarPerfilDto) => dto.nombre !== undefined)
  @Transform(recortar)
  @IsString({ message: 'El nombre es obligatorio' })
  @IsNotEmpty({ message: 'El nombre es obligatorio' })
  @MaxLength(100, { message: 'El nombre no puede superar los 100 caracteres' })
  nombre?: string;

  // Un apellido vacío se guarda como null, para poder borrarlo.
  @IsOptional()
  @Transform((params) => {
    const valor = recortar(params);
    return valor === '' ? null : valor;
  })
  @IsString({ message: 'El apellido no es válido' })
  @MaxLength(100, {
    message: 'El apellido no puede superar los 100 caracteres',
  })
  apellido?: string | null;

  @ValidateIf((dto: ActualizarPerfilDto) => dto.email !== undefined)
  @Transform(normalizarEmail)
  @IsEmail({}, { message: 'El correo no es válido' })
  @MaxLength(191, { message: 'El correo no puede superar los 191 caracteres' })
  email?: string;
}
