import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength, ValidateIf } from 'class-validator';
import {
  SiTieneValor,
  TelefonoOpcional,
  vacioANull,
} from '../../auth/dto/opcionales.js';
import { recortar } from '../../auth/dto/recortar.js';

const NombreSucursal = () =>
  applyDecorators(
    Transform(recortar),
    IsString({ message: 'El nombre de la sucursal es obligatorio' }),
    IsNotEmpty({ message: 'El nombre de la sucursal es obligatorio' }),
    MaxLength(100, {
      message: 'El nombre de la sucursal no puede superar los 100 caracteres',
    }),
  );

// Dirección y teléfono son opcionales; vacíos se borran.
class DatosSucursal {
  @Transform(vacioANull)
  @SiTieneValor()
  @IsString({ message: 'La dirección no es válida' })
  @MaxLength(200, {
    message: 'La dirección no puede superar los 200 caracteres',
  })
  direccion?: string | null;

  @TelefonoOpcional()
  telefono?: string | null;
}

export class CrearSucursalDto extends DatosSucursal {
  @NombreSucursal()
  nombre: string;
}

export class EditarSucursalDto extends DatosSucursal {
  // Si viene, no puede quedar vacío.
  @ValidateIf((_, valor) => valor !== undefined)
  @NombreSucursal()
  nombre?: string;
}
