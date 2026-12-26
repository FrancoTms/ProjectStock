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

// Hasta cuánto reponer en una sucursal (HU-02-38): el máximo o, si no tiene, el doble del
// mínimo. null = no tiene ninguno de los dos. Un mínimo en 0 es como no tenerlo. s: la
// tabla stock.
export const OBJETIVO = Prisma.sql`
  COALESCE(s.stock_maximo, NULLIF(s.stock_minimo, 0) * 2)`;

// Qué tan urgente es reponer en una sucursal (HU-02-37): qué parte del mínimo queda.
// De menor a mayor deja primero lo que no tiene stock, después lo crítico y lo bajo.
// null = sin mínimo y con stock. s: la tabla stock.
export const URGENCIA = Prisma.sql`
  CASE
    WHEN s.stock_minimo > 0 THEN s.cantidad * 1E0 / s.stock_minimo
    WHEN s.cantidad <= 0 THEN 0
  END`;
