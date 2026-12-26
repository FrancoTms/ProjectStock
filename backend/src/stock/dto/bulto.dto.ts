import { applyDecorators } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsNumber, IsObject, IsUUID, ValidateNested } from 'class-validator';
import { SiTieneValor } from '../../auth/dto/opcionales.js';

// En qué presentación se contó (HU-02-09).
export class BultoDto {
  @IsUUID(undefined, { message: 'La presentación elegida no es válida' })
  presentacionId: string;

  // Las que traía al elegirla: si ya no son esas, el resultado sería otro.
  @IsNumber(
    { maxDecimalPlaces: 3 },
    { message: 'Falta cuánto trae la presentación' },
  )
  unidades: number;
}

// null o sin definir = la cantidad ya está en la unidad del producto.
export const BultoOpcional = () =>
  applyDecorators(
    SiTieneValor(),
    IsObject({ message: 'La presentación elegida no es válida' }),
    ValidateNested(),
    Type(() => BultoDto),
  );
