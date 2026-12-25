import { ConflictException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { conVariante } from './variantes.js';

export type Importe = Prisma.Decimal | number;

// Costo, margen y precio de venta (HU-02-11). El costo y el precio se cargan los dos con
// IVA incluido, así que se comparan directo. Si el costo pasara a cargarse sin IVA, el
// cambio va acá y en frontend/src/lib/precios.ts.

// Porcentaje sobre el costo. null = sin costo cargado, o en 0.
export function margenDe(precio: Importe, costo: Importe | null) {
  const base = new Prisma.Decimal(costo ?? 0);
  return base.gt(0)
    ? new Prisma.Decimal(precio)
        .minus(base)
        .div(base)
        .times(100)
        .toDecimalPlaces(1)
    : null;
}

export const quedaBajoCosto = (precio: Importe, costo: Importe | null) =>
  costo !== null && new Prisma.Decimal(precio).lt(costo);

export type Precios = { precioVenta: Importe; precioCosto: Importe | null };

export type EnVenta = Precios & {
  variante: string | null;
  // Cómo estaba. Sin esto, es nuevo.
  antes?: Precios;
};

export const iguales = (a: Importe | null, b: Importe | null) =>
  a === null || b === null ? a === b : new Prisma.Decimal(a).eq(b);

// Rechaza lo que pasa a venderse por debajo del costo hasta que se confirme. Lo que ya
// estaba así y no cambió no frena la edición. Va solo para quien puede ver los costos: el
// rechazo le diría a otro entre qué valores está.
export function exigirPrecioSobreCosto(nombre: string, enVenta: EnVenta[]) {
  const bajoCosto = enVenta.filter(
    ({ precioVenta, precioCosto, antes }) =>
      quedaBajoCosto(precioVenta, precioCosto) &&
      !(
        antes &&
        iguales(antes.precioVenta, precioVenta) &&
        iguales(antes.precioCosto, precioCosto)
      ),
  );
  if (!bajoCosto.length) return;
  const cuales = bajoCosto.map(({ variante }) =>
    conVariante({ nombre, variante }),
  );
  throw new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    codigo: 'PRECIO_BAJO_COSTO',
    message:
      cuales.length === 1
        ? `El precio de venta de ${cuales[0]} queda por debajo del costo`
        : `El precio de venta de ${cuales.length} variantes queda por debajo del costo`,
    // Con variantes, cuáles son: "M / Rojo".
    variantes: bajoCosto.flatMap(({ variante }) => variante ?? []),
  });
}
