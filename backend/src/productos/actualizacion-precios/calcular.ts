import { BadRequestException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { iguales, quedaBajoCosto } from '../precios.js';
import type { RevisarPreciosDto } from './dto/actualizar-precios.dto.js';

type Decimal = Prisma.Decimal;

export type Ajuste = Pick<
  RevisarPreciosDto,
  'que' | 'tipo' | 'valor' | 'redondeo' | 'sentido'
>;

// El mismo que el de la carga de un producto.
const IMPORTE_MAXIMO = 9_999_999_999;
const PORCENTAJE_MAXIMO = 1000;

const SENTIDOS = {
  CERCANO: Prisma.Decimal.ROUND_HALF_UP,
  ARRIBA: Prisma.Decimal.ROUND_CEIL,
  ABAJO: Prisma.Decimal.ROUND_FLOOR,
} as const;

export function exigirPorcentajeValido({ tipo, valor }: Ajuste) {
  if (tipo !== 'PORCENTAJE') return;
  if (valor <= -100) {
    throw new BadRequestException('No se puede bajar un 100 % o más');
  }
  if (valor > PORCENTAJE_MAXIMO) {
    throw new BadRequestException(
      `El porcentaje puede ser de hasta ${PORCENTAJE_MAXIMO} %`,
    );
  }
}

const ajustar = (importe: Decimal, { tipo, valor }: Ajuste) =>
  (tipo === 'PORCENTAJE'
    ? importe.times(new Prisma.Decimal(valor).plus(100)).div(100)
    : importe.plus(valor)
  ).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

const redondear = (importe: Decimal, { redondeo, sentido }: Ajuste) =>
  redondeo ? importe.toNearest(redondeo, SENTIDOS[sentido]) : importe;

export type Cambio<T = Decimal> = { antes: T; despues: T };

// Un precio que se vende o que siguen las variantes sin uno propio.
export type PrecioCalculado = Cambio & {
  // Pasa a venderse por debajo del costo. Solo se le dice a quien puede ver los costos.
  bajoCosto: boolean;
};

export type Actualizable = {
  precioCosto: Decimal | null;
  precioVenta: Decimal;
  conVariantes: boolean;
  variantes: { id: string; precioVenta: Decimal; precioPropio: boolean }[];
};

// Cómo queda un producto, con las variantes que tienen un precio propio: las demás siguen
// al producto. problema: por qué no se puede actualizar. Vale para el producto entero,
// así no queda a medias.
export function calcular(producto: Actualizable, ajuste: Ajuste) {
  const { precioCosto, precioVenta, conVariantes, variantes } = producto;
  const conCosto = ajuste.que !== 'PRECIO';
  const conPrecio = ajuste.que !== 'COSTO';
  const costo: Cambio<Decimal | null> = {
    antes: precioCosto,
    despues:
      conCosto && precioCosto ? ajustar(precioCosto, ajuste) : precioCosto,
  };
  const calcularPrecio = (
    antes: Decimal,
    seVende: boolean,
  ): PrecioCalculado => {
    const despues = conPrecio
      ? redondear(ajustar(antes, ajuste), ajuste)
      : antes;
    return {
      antes,
      despues,
      bajoCosto:
        seVende &&
        quedaBajoCosto(despues, costo.despues) &&
        !(iguales(antes, despues) && iguales(costo.antes, costo.despues)),
    };
  };
  const precio = calcularPrecio(
    precioVenta,
    !conVariantes || variantes.some((v) => !v.precioPropio),
  );
  const propios = variantes
    .filter((v) => v.precioPropio)
    .map((v) => ({ id: v.id, ...calcularPrecio(v.precioVenta, true) }));
  return {
    costo,
    precio,
    propios,
    problema: problemaDe(ajuste, costo, [precio, ...propios]),
  };
}

function problemaDe(
  { que }: Ajuste,
  costo: Cambio<Decimal | null>,
  precios: PrecioCalculado[],
) {
  if (que === 'COSTO' && !costo.antes) return 'No tiene un costo cargado';
  if (costo.despues?.lt(0)) return 'El costo quedaría por debajo de 0';
  if (precios.some((p) => p.despues.lt(0))) {
    return 'El precio quedaría por debajo de 0';
  }
  if (precios.some((p) => p.despues.eq(0) && !p.antes.eq(0))) {
    return 'El precio quedaría en 0';
  }
  if (costo.despues?.gt(IMPORTE_MAXIMO)) return 'El costo sería demasiado alto';
  if (precios.some((p) => p.despues.gt(IMPORTE_MAXIMO))) {
    return 'El precio sería demasiado alto';
  }
  const cambia = [costo, ...precios].some((p) => !iguales(p.antes, p.despues));
  return cambia ? null : 'Queda igual';
}
