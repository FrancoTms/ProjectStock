import { applyDecorators } from '@nestjs/common';
import { Transform, Type } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsNumber,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { vacioANull } from '../../../auth/dto/opcionales.js';
import { recortar } from '../../../auth/dto/recortar.js';
import { FUNCIONES, type Funcion } from '../../../planes/funciones.js';

// null es un valor válido ("a definir", "sin límite"), pero hay que mandarlo.
const OExplicitoNull = () => ValidateIf((_, valor) => valor !== null);

const Limite = (que: string) => {
  const message = `El límite de ${que} tiene que ser un número entero desde 1, o sin límite`;
  return applyDecorators(
    OExplicitoNull(),
    IsInt({ message }),
    Min(1, { message }),
    Max(100_000, { message: `El límite de ${que} es demasiado alto` }),
  );
};

const PRECIO_INVALIDO =
  'El precio tiene que ser un número desde 0, con hasta dos decimales';

class CaracteristicaDto {
  @IsString()
  titulo: string;

  @Transform(recortar)
  @IsString({ message: 'Completá los textos de la comparación' })
  @IsNotEmpty({ message: 'Completá los textos de la comparación' })
  @MaxLength(200, {
    message: 'Cada texto de la comparación puede tener hasta 200 caracteres',
  })
  valor: string;
}

// El plan completo, como queda después del cambio.
export class EditarPlanDto {
  @OExplicitoNull()
  @IsNumber({ maxDecimalPlaces: 2 }, { message: PRECIO_INVALIDO })
  @Min(0, { message: PRECIO_INVALIDO })
  @Max(999_999_999, { message: 'El precio es demasiado alto' })
  precioMensual: number | null;

  @Limite('usuarios')
  maxUsuarios: number | null;

  @Limite('administradores')
  maxAdministradores: number | null;

  @Limite('sucursales')
  maxSucursales: number | null;

  @IsArray({ message: 'Elegí las funciones del plan' })
  @ArrayUnique({ message: 'Hay funciones repetidas' })
  @IsIn(Object.keys(FUNCIONES), {
    each: true,
    message: 'Esa función no existe',
  })
  funciones: Funcion[];

  @Transform(vacioANull)
  @OExplicitoNull()
  @IsString({ message: 'La descripción no es válida' })
  @MaxLength(190, {
    message: 'La descripción puede tener hasta 190 caracteres',
  })
  descripcion: string | null;

  @Transform(recortar)
  @IsString({ message: 'Describí los usuarios que incluye' })
  @IsNotEmpty({ message: 'Describí los usuarios que incluye' })
  @MaxLength(190, {
    message: 'El texto de usuarios puede tener hasta 190 caracteres',
  })
  usuariosDescripcion: string;

  @IsArray({ message: 'Completá los textos de la comparación' })
  @ValidateNested({ each: true })
  @Type(() => CaracteristicaDto)
  caracteristicas: CaracteristicaDto[];

  // La que traía el plan al abrirlo: si otra persona lo cambió en el medio, no se
  // pisa su cambio.
  @IsISO8601({}, { message: 'Falta la versión del plan' })
  actualizadoEn: string;
}
