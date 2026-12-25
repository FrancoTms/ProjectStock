import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { SiTieneValor } from '../../auth/dto/opcionales.js';
import { unirEspacios } from '../../auth/dto/recortar.js';

const MaximoMarca = () =>
  MaxLength(60, { message: 'La marca no puede superar los 60 caracteres' });

// La de un producto. Vacía = sin marca.
export const MarcaOpcional = () =>
  applyDecorators(
    Transform(({ value }: { value: unknown }) => {
      const limpia = unirEspacios({ value });
      return limpia === '' ? null : limpia;
    }),
    SiTieneValor(),
    IsString({ message: 'La marca no es válida' }),
    MaximoMarca(),
  );

export class EditarMarcaDto {
  @Transform(unirEspacios)
  @IsString({ message: 'El nombre de la marca es obligatorio' })
  @IsNotEmpty({ message: 'El nombre de la marca es obligatorio' })
  @MaximoMarca()
  nombre: string;
}
