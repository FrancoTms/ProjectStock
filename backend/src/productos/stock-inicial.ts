import { Prisma } from '../generated/prisma/client.js';

// Cada producto que se vende tiene su fila de stock en todas las sucursales, también en las
// desactivadas: así un movimiento siempre encuentra la fila para bloquear, y en los
// listados nadie falta por no tener stock. Las dos altas van dentro de conCupo(),
// que las atiende de a una: si no, un producto y una sucursal creados a la vez
// podrían quedar sin su fila. El que agrupa variantes no lleva stock: lo llevan ellas.

// Si tiene variantes, abre el de todas: van creadas antes.
export const abrirStockDeProducto = (
  tx: Prisma.TransactionClient,
  negocioId: string,
  productoId: string,
) =>
  tx.$executeRaw`
    INSERT INTO stock (producto_id, sucursal_id, negocio_id)
    SELECT p.id, s.id, s.negocio_id
    FROM productos p JOIN sucursales s ON s.negocio_id = p.negocio_id
    WHERE p.negocio_id = ${negocioId} AND p.con_variantes = false
      AND (p.id = ${productoId} OR p.producto_padre_id = ${productoId})`;

// El de muchos productos simples a la vez, como los de una importación.
export const abrirStockDeProductos = (
  tx: Prisma.TransactionClient,
  negocioId: string,
  productoIds: string[],
) =>
  tx.$executeRaw`
    INSERT INTO stock (producto_id, sucursal_id, negocio_id)
    SELECT p.id, s.id, s.negocio_id
    FROM productos p JOIN sucursales s ON s.negocio_id = p.negocio_id
    WHERE p.negocio_id = ${negocioId} AND p.con_variantes = false
      AND p.id IN (${Prisma.join(productoIds)})`;

export const abrirStockDeSucursal = (
  tx: Prisma.TransactionClient,
  negocioId: string,
  sucursalId: string,
) =>
  tx.$executeRaw`
    INSERT INTO stock (producto_id, sucursal_id, negocio_id)
    SELECT id, ${sucursalId}, negocio_id FROM productos
    WHERE negocio_id = ${negocioId} AND con_variantes = false`;
