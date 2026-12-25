import {
  ArrayMaxSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
  NotEquals,
  ValidateIf,
} from 'class-validator';
import { Filtro } from '../../dto/filtros-de-listado.dto.js';

const ALCANCES = ['FILTRO', 'SELECCION'] as const;
const QUE = ['COSTO', 'PRECIO', 'AMBOS'] as const;
const TIPOS = ['PORCENTAJE', 'MONTO'] as const;
// A múltiplos de cuánto. 0 = sin redondear.
const REDONDEOS = [0, 1, 10, 50, 100, 500, 1000] as const;
const SENTIDOS = ['CERCANO', 'ARRIBA', 'ABAJO'] as const;

// Los mismos topes están en frontend/src/lib/actualizacion-precios.ts.
const MAXIMO_SELECCION = 500;
const MONTO_MAXIMO = 9_999_999_999;

export class RevisarPreciosDto {
  @IsIn(ALCANCES, { message: 'Elegí qué productos vas a actualizar' })
  alcance: (typeof ALCANCES)[number];

  // Con FILTRO. Sin ninguno de los dos, todos los activos. Una categoría principal
  // incluye los productos de sus subcategorías.
  @Filtro()
  @IsUUID(undefined, { message: 'La categoría no es válida' })
  categoriaId?: string | null;

  @Filtro()
  @IsUUID(undefined, { message: 'La marca no es válida' })
  marcaId?: string | null;

  // Los que alcanza el filtro y se quitaron de la vista previa.
  @IsOptional()
  @IsArray({ message: 'Los productos quitados no son válidos' })
  @ArrayMaxSize(MAXIMO_SELECCION, {
    message: `Podés quitar hasta ${MAXIMO_SELECCION} productos: elegí un filtro más chico`,
  })
  @IsUUID(undefined, {
    each: true,
    message: 'Alguno de los productos quitados no es válido',
  })
  excluidos?: string[] | null;

  @ValidateIf((dto: RevisarPreciosDto) => dto.alcance === 'SELECCION')
  @IsArray({ message: 'Agregá al menos un producto' })
  @ArrayNotEmpty({ message: 'Agregá al menos un producto' })
  @ArrayMaxSize(MAXIMO_SELECCION, {
    message: `Podés elegir hasta ${MAXIMO_SELECCION} productos`,
  })
  @ArrayUnique({ message: 'Hay un producto repetido' })
  @IsUUID(undefined, {
    each: true,
    message: 'Alguno de los productos elegidos no es válido',
  })
  productoIds?: string[];

  @IsIn(QUE, { message: 'Elegí si actualizás el costo, el precio o ambos' })
  que: (typeof QUE)[number];

  @IsIn(TIPOS, { message: 'Elegí un porcentaje o un monto fijo' })
  tipo: (typeof TIPOS)[number];

  // Negativo = baja. Los topes de un porcentaje los controla exigirPorcentajeValido().
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'Ingresá cuánto cambia, con hasta dos decimales' },
  )
  @NotEquals(0, { message: 'Ingresá cuánto cambia: no puede ser 0' })
  @Min(-MONTO_MAXIMO, { message: 'El monto es demasiado alto' })
  @Max(MONTO_MAXIMO, { message: 'El monto es demasiado alto' })
  valor: number;

  // Solo del precio de venta: el costo queda con sus centavos.
  @IsIn(REDONDEOS, { message: 'El redondeo no es válido' })
  redondeo: (typeof REDONDEOS)[number];

  @IsIn(SENTIDOS, { message: 'Elegí hacia dónde se redondea' })
  sentido: (typeof SENTIDOS)[number];
}

export class ActualizarPreciosDto extends RevisarPreciosDto {
  // La de la vista previa que se está confirmando.
  @IsString({ message: 'Revisá la vista previa antes de confirmar' })
  @IsNotEmpty({ message: 'Revisá la vista previa antes de confirmar' })
  huella: string;

  // Ya se confirmó que algunos quedan por debajo del costo (HU-02-11).
  @IsOptional()
  @IsBoolean({ message: 'Confirmá si se guardan por debajo del costo' })
  aunqueBajoCosto?: boolean;
}
