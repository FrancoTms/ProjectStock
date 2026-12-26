import { Prisma } from '../generated/prisma/client.js';
import { hoyDe } from './por-llegar.js';

// Lo que está apartado para clientes (HU-02-42). El stock no cambia: lo disponible es el
// stock menos esto. Sale de la fecha en cada consulta, así que al vencer una reserva la
// cantidad vuelve a estar disponible sola.
export type Reservado = {
  productoId: string;
  sucursalId: string;
  cantidad: Prisma.Decimal;
};

type Consultas = Pick<Prisma.TransactionClient, '$queryRaw' | 'negocio'>;

// Sin cancelar y sin vencer: el día del vencimiento todavía vale. r: la tabla reservas.
export const estaVigente = (hoy: string) =>
  Prisma.sql`r.cancelada_en IS NULL AND r.vencimiento >= ${hoy}`;

// Cuánto hay reservado de cada producto en cada una de esas sucursales. Los que no tienen
// nada no vienen. hoy: el día de la empresa, si ya se sabe; si no, db es el de deEmpresa().
export async function buscarReservado(
  db: Consultas,
  negocioId: string,
  productoIds: string[],
  sucursalIds: string[],
  hoy?: string,
): Promise<Reservado[]> {
  if (!productoIds.length || !sucursalIds.length) return [];
  const dia = hoy ?? (await hoyDe(db));
  return db.$queryRaw<Reservado[]>(Prisma.sql`
    SELECT r.producto_id AS productoId, r.sucursal_id AS sucursalId,
      SUM(r.cantidad) AS cantidad
    FROM reservas r
    WHERE r.negocio_id = ${negocioId}
      AND r.producto_id IN (${Prisma.join(productoIds)})
      AND r.sucursal_id IN (${Prisma.join(sucursalIds)})
      AND ${estaVigente(dia)}
    GROUP BY r.producto_id, r.sucursal_id`);
}

// En una sola sucursal: devuelve cómo saber cuánto hay reservado de cada uno.
export async function reservadoEn(
  db: Consultas,
  negocioId: string,
  productoIds: string[],
  sucursalId: string,
  hoy?: string,
) {
  const reservas = await buscarReservado(
    db,
    negocioId,
    productoIds,
    [sucursalId],
    hoy,
  );
  const porProducto = new Map(reservas.map((r) => [r.productoId, r.cantidad]));
  return (productoId: string) =>
    porProducto.get(productoId) ?? new Prisma.Decimal(0);
}

// Va junto a cada cantidad de stock que se muestra. Recibe las reservas que son de ella.
// Lo disponible puede ser negativo: se perdió algo que estaba reservado.
export function conDisponible(cantidad: Prisma.Decimal, reservas: Reservado[]) {
  const reservado = Prisma.Decimal.sum(0, ...reservas.map((r) => r.cantidad));
  return { reservado, disponible: cantidad.minus(reservado) };
}
