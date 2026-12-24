import { Prisma } from '../generated/prisma/client.js';

// Estado del stock (HU-02-23), del más urgente al normal. Los textos están en
// frontend/src/lib/stock.ts.
export const NIVELES = ['sin', 'critico', 'bajo', 'normal'] as const;

export type Nivel = (typeof NIVELES)[number];

// Única definición: sin stock = 0 o menos; crítico = hasta el 50% del mínimo; bajo =
// hasta el mínimo; normal = por encima. Sin mínimo no hay bajo ni crítico.
export const nivelDe = (cantidad: Prisma.Sql, minimo: Prisma.Sql) => Prisma.sql`
  CASE
    WHEN ${cantidad} <= 0 THEN 'sin'
    WHEN ${cantidad} * 2 <= ${minimo} THEN 'critico'
    WHEN ${cantidad} <= ${minimo} THEN 'bajo'
    ELSE 'normal'
  END`;

// Cuánto falta para llegar al máximo en una sucursal, si no está en nivel normal
// (HU-02-35). null = no hace falta reponer o no tiene máximo. s: la tabla stock.
export const A_REPONER = Prisma.sql`
  CASE
    WHEN ${nivelDe(Prisma.sql`s.cantidad`, Prisma.sql`s.stock_minimo`)} <> 'normal'
      AND s.stock_maximo > s.cantidad
    THEN s.stock_maximo - s.cantidad
  END`;
