import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import {
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsIn,
  IsNotEmpty,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { SiTieneValor, vacioANull } from '../../auth/dto/opcionales.js';
import { recortar } from '../../auth/dto/recortar.js';
import { TODOS_LOS_PERMISOS, type CodigoPermiso } from '../catalogo.js';

const NombreRol = () =>
  applyDecorators(
    Transform(recortar),
    IsString({ message: 'El nombre del rol es obligatorio' }),
    IsNotEmpty({ message: 'El nombre del rol es obligatorio' }),
    MaxLength(50, {
      message: 'El nombre del rol no puede superar los 50 caracteres',
    }),
  );

const PermisosRol = () =>
  applyDecorators(
    IsArray({ message: 'Elegí al menos un permiso' }),
    ArrayNotEmpty({ message: 'Elegí al menos un permiso' }),
    ArrayUnique({ message: 'Hay permisos repetidos' }),
    IsIn(TODOS_LOS_PERMISOS, {
      each: true,
      message: 'Alguno de los permisos no existe',
    }),
  );

class DatosRol {
  // Opcional; vacía se borra.
  @Transform(vacioANull)
  @SiTieneValor()
  @IsString({ message: 'La descripción no es válida' })
  @MaxLength(150, {
    message: 'La descripción no puede superar los 150 caracteres',
  })
  descripcion?: string | null;
}

export class CrearRolDto extends DatosRol {
  @NombreRol()
  nombre: string;

  @PermisosRol()
  permisos: CodigoPermiso[];
}

export class EditarRolDto extends DatosRol {
  // Si vienen, no pueden quedar vacíos.
  @ValidateIf((_, valor) => valor !== undefined)
  @NombreRol()
  nombre?: string;

  @ValidateIf((_, valor) => valor !== undefined)
  @PermisosRol()
  permisos?: CodigoPermiso[];
}
