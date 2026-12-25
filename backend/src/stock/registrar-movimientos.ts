import { NotFoundException } from '@nestjs/common';
import { autorDe } from '../auditoria/registrar-actividad.js';
import { Prisma, type TipoMovimiento } from '../generated/prisma/client.js';

type NuevosMovimientos = {
  tipo: TipoMovimiento;
  sucursalId: string;
  // Quién lo hizo; null = el sistema.
  usuarioId: string | null;
  // + entra, - sale.
  movimientos: { productoId: string; cantidad: Prisma.Decimal | number }[];
};

// Bloquea el stock de esos productos en una sucursal y devuelve cuánto hay de cada
// uno. Si dos operaciones los mueven a la vez, la segunda espera y parte de lo que
// dejó la primera. Tiene que ser la primera consulta de la transacción: la primera
// lectura común fija lo que ven las demás.
export async function bloquearStock(
  tx: Prisma.TransactionClient,
  negocioId: string,
  sucursalId: string,
  productoIds: string[],
) {
  const ids = [...new Set(productoIds)];
  // Siempre en el mismo orden, para que dos operaciones no se traben entre sí.
  const filas = await tx.$queryRaw<
    { productoId: string; cantidad: Prisma.Decimal }[]
  >(Prisma.sql`
    SELECT producto_id AS productoId, cantidad
    FROM stock
    WHERE negocio_id = ${negocioId} AND sucursal_id = ${sucursalId}
      AND producto_id IN (${Prisma.join(ids)})
    ORDER BY producto_id
    FOR UPDATE`);
  // De otra empresa, inexistente o el que agrupa variantes, que no lleva stock.
  if (filas.length !== ids.length) throw productoNoDisponible();
  return new Map(filas.map((fila) => [fila.productoId, fila.cantidad]));
}

export const productoNoDisponible = () =>
  new NotFoundException(
    'Alguno de los productos elegidos ya no está disponible',
  );

// Única forma de cambiar el stock (HU-02-24): guarda los movimientos y la cantidad
// que dejan. Va con el `tx` de la operación (venta, ajuste…): si esa se deshace, el
// stock también. No controla permisos, unidades de medida ni si alcanza el stock.
export async function registrarMovimientos(
  tx: Prisma.TransactionClient,
  negocioId: string,
  { tipo, sucursalId, usuarioId, movimientos }: NuevosMovimientos,
) {
  if (!movimientos.length) return;
  const stock = await bloquearStock(
    tx,
    negocioId,
    sucursalId,
    movimientos.map((m) => m.productoId),
  );
  const autor = await autorDe(tx, negocioId, usuarioId);

  const filas = movimientos.map(({ productoId, cantidad }) => {
    // Un producto puede venir más de una vez: cada una parte de la anterior.
    const stockResultante = stock.get(productoId)!.plus(cantidad);
    stock.set(productoId, stockResultante);
    return {
      negocioId,
      productoId,
      sucursalId,
      usuarioId,
      autor,
      tipo,
      cantidad,
      stockResultante,
    };
  });
  await tx.movimientoStock.createMany({ data: filas });

  const cantidades = [...stock].map(
    ([productoId, cantidad]) => Prisma.sql`WHEN ${productoId} THEN ${cantidad}`,
  );
  await tx.$executeRaw(Prisma.sql`
    UPDATE stock
    SET cantidad = CASE producto_id ${Prisma.join(cantidades, ' ')} END
    WHERE negocio_id = ${negocioId} AND sucursal_id = ${sucursalId}
      AND producto_id IN (${Prisma.join([...stock.keys()])})`);
}
