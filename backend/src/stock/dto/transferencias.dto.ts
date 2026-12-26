import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsIn,
  IsNumber,
  IsPositive,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { Dia } from '../../auditoria/dto/listar-actividad.dto.js';
import { SiTieneValor, vacioANull } from '../../auth/dto/opcionales.js';
import {
  DestinoDiferencia,
  EstadoTransferencia,
  type MotivoMovimiento,
} from '../../generated/prisma/client.js';
import {
  Filtro,
  PaginaDto,
} from '../../productos/dto/filtros-de-listado.dto.js';
import { Cantidad, STOCK_MAXIMO } from './ajustar-stock.dto.js';
import { LoteElegido } from './lotes.dto.js';

class CantidadEnviadaDto {
  @IsUUID(undefined, { message: 'El producto elegido no es válido' })
  productoId: string;

  // Cuántos decimales acepta depende de la unidad del producto.
  @IsNumber(
    { maxDecimalPlaces: 3 },
    { message: 'La cantidad tiene que ser un número, con hasta 3 decimales' },
  )
  @IsPositive({ message: 'La cantidad tiene que ser mayor que 0' })
  @Max(STOCK_MAXIMO, { message: 'La cantidad es demasiado alta' })
  cantidad: number;

  // De cuál sale (HU-02-39). Sin indicar, primero lo que vence antes.
  @LoteElegido()
  loteId?: string | null;
}

export class EnviarTransferenciaDto {
  @IsUUID(undefined, { message: 'Elegí la sucursal de origen' })
  origenId: string;

  @IsUUID(undefined, { message: 'Elegí la sucursal de destino' })
  destinoId: string;

  @Transform(vacioANull)
  @SiTieneValor()
  @IsString({ message: 'La observación no es válida' })
  @MaxLength(300, {
    message: 'La observación puede tener hasta 300 caracteres',
  })
  observacion?: string | null;

  // Qué día se espera que llegue (HU-02-41). Sin indicar, no se marca como atrasada.
  @Dia()
  fechaEstimada?: string | null;

  @IsArray({ message: 'Agregá al menos un producto' })
  @ArrayNotEmpty({ message: 'Agregá al menos un producto' })
  @ArrayMaxSize(200, {
    message: 'Podés transferir hasta 200 productos a la vez',
  })
  @ArrayUnique((p?: CantidadEnviadaDto) => p?.productoId, {
    message: 'Hay un producto repetido',
  })
  @ValidateNested({ each: true })
  @Type(() => CantidadEnviadaDto)
  productos: CantidadEnviadaDto[];
}

export class CambiarFechaEstimadaDto {
  // Vacía = sin fecha.
  @Dia()
  fechaEstimada?: string | null;
}

// Por qué llegó menos (HU-02-32). Son también tipos de merma, para que sumen en sus
// totales si se da por perdido.
export const MOTIVOS_DIFERENCIA = [
  'FALTANTE',
  'ROTURA',
  'VENCIDO',
  'ROBO',
] as const satisfies MotivoMovimiento[];

class DiferenciaDto {
  @IsUUID(undefined, { message: 'El producto elegido no es válido' })
  productoId: string;

  // Lo que llegó: puede ser 0.
  @Cantidad()
  recibida: number;

  @IsIn(MOTIVOS_DIFERENCIA, { message: 'Elegí por qué llegó menos' })
  motivo: (typeof MOTIVOS_DIFERENCIA)[number];

  @IsIn(Object.values(DestinoDiferencia), {
    message: 'Elegí qué hacer con lo que no llegó',
  })
  destino: DestinoDiferencia;
}

export class RecibirTransferenciaDto {
  // Solo los productos de los que llegó menos. Los demás llegaron completos.
  @SiTieneValor()
  @IsArray({ message: 'Las diferencias no son válidas' })
  @ArrayMaxSize(200, { message: 'Hay demasiados productos' })
  @ArrayUnique((d?: DiferenciaDto) => d?.productoId, {
    message: 'Hay un producto repetido',
  })
  @ValidateNested({ each: true })
  @Type(() => DiferenciaDto)
  diferencias?: DiferenciaDto[] | null;

  @Transform(vacioANull)
  @SiTieneValor()
  @IsString({ message: 'La observación no es válida' })
  @MaxLength(300, {
    message: 'La observación puede tener hasta 300 caracteres',
  })
  observacion?: string | null;
}

export class ListarTransferenciasDto extends PaginaDto {
  @Filtro()
  @IsIn(Object.values(EstadoTransferencia), {
    message: 'El estado no es válido',
  })
  estado?: EstadoTransferencia | null;
}
