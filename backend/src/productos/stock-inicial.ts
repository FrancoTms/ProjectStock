import type { Prisma } from '../generated/prisma/client.js';

// Cada producto tiene su fila de stock en todas las sucursales, también en las
// desactivadas: así un movimiento siempre encuentra la fila para bloquear, y en los
// listados nadie falta por no tener stock. Las dos altas van dentro de conCupo(),
// que las atiende de a una: si no, un producto y una sucursal creados a la vez
// podrían quedar sin su fila.

export const abrirStockDeProducto = (
  tx: Prisma.TransactionClient,
  negocioId: string,
  productoId: string,
) =>
  tx.$executeRaw`
    INSERT INTO stock (producto_id, sucursal_id, negocio_id)
    SELECT ${productoId}, id, negocio_id FROM sucursales WHERE negocio_id = ${negocioId}`;

export const abrirStockDeSucursal = (
  tx: Prisma.TransactionClient,
  negocioId: string,
  sucursalId: string,
) =>
  tx.$executeRaw`
    INSERT INTO stock (producto_id, sucursal_id, negocio_id)
    SELECT id, ${sucursalId}, negocio_id FROM productos WHERE negocio_id = ${negocioId}`;
