import { Transform } from 'class-transformer';
import { IsString, IsUUID, MaxLength, ValidateIf } from 'class-validator';
import { unirEspacios } from '../../auth/dto/recortar.js';

export class DefinirUbicacionDto {
  @IsUUID(undefined, { message: 'El producto no es válido' })
  productoId: string;

  @IsUUID(undefined, { message: 'La sucursal no es válida' })
  sucursalId: string;

  // Texto libre: "Góndola 3, estante B". Vacío o null la quita.
  @Transform(({ value }: { value: unknown }) => unirEspacios({ value }) || null)
  @ValidateIf((_, valor) => valor !== null)
  @IsString({ message: 'La ubicación no es válida' })
  // El mismo tope está en frontend/src/components/UbicacionStock.tsx.
  @MaxLength(60, {
    message: 'La ubicación no puede superar los 60 caracteres',
  })
  ubicacion: string | null;
}
