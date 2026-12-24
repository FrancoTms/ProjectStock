import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import {
  IsNotEmpty,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { SiTieneValor, vacioANull } from '../../auth/dto/opcionales.js';

const limpiar = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value;

const NombreCategoria = () =>
  applyDecorators(
    Transform(limpiar),
    IsString({ message: 'El nombre de la categoría es obligatorio' }),
    IsNotEmpty({ message: 'El nombre de la categoría es obligatorio' }),
    MaxLength(60, {
      message: 'El nombre de la categoría no puede superar los 60 caracteres',
    }),
  );

class DatosCategoria {
  // Vacía = es una categoría principal.
  @Transform(vacioANull)
  @SiTieneValor()
  @IsUUID(undefined, { message: 'Elegí una categoría de la lista' })
  categoriaPadreId?: string | null;
}

export class CrearCategoriaDto extends DatosCategoria {
  @NombreCategoria()
  nombre: string;
}

export class EditarCategoriaDto extends DatosCategoria {
  // Si viene, no puede quedar vacío.
  @ValidateIf((_, valor) => valor !== undefined)
  @NombreCategoria()
  nombre?: string;
}

export class MoverProductosDto {
  @IsUUID(undefined, { message: 'Elegí a qué categoría pasan los productos' })
  destinoId: string;
}
