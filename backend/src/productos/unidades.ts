import type { Prisma, UnidadMedida } from '../generated/prisma/client.js';

// Decimales que acepta la cantidad de cada unidad (HU-02-08). El máximo es 3: es lo
// que guarda la base. Los textos están en frontend/src/lib/productos.ts.
const DECIMALES: Record<UnidadMedida, number> = {
  UNIDAD: 0,
  KG: 3,
  G: 3,
  LITRO: 3,
  ML: 3,
  METRO: 3,
};

export const ABREVIATURAS: Record<UnidadMedida, string> = {
  UNIDAD: 'unidad',
  KG: 'kg',
  G: 'g',
  LITRO: 'l',
  ML: 'ml',
  METRO: 'm',
};

export const textoCantidad = (cantidad: Prisma.Decimal | number) =>
  Number(cantidad).toLocaleString('es-AR', { maximumFractionDigits: 3 });

// "3 unidades", "0,5 kg".
export const textoConUnidad = (
  cantidad: Prisma.Decimal | number,
  unidad: UnidadMedida,
) =>
  unidad === 'UNIDAD' && Number(cantidad) !== 1
    ? `${textoCantidad(cantidad)} unidades`
    : `${textoCantidad(cantidad)} ${ABREVIATURAS[unidad]}`;

export const UNIDADES = Object.keys(DECIMALES) as UnidadMedida[];

// Todo lo que reciba una cantidad de un producto (stock inicial, ajustes, ventas…)
// tiene que controlarla con esto. null = es válida.
export function errorDeCantidad(unidad: UnidadMedida, cantidad: number) {
  if (!Number.isFinite(cantidad)) return 'La cantidad no es válida';
  const decimales = DECIMALES[unidad];
  if (Number(cantidad.toFixed(decimales)) === cantidad) return null;
  return decimales === 0
    ? 'Este producto se maneja por unidad: la cantidad tiene que ser entera'
    : `La cantidad puede tener hasta ${decimales} decimales`;
}
