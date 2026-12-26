import { Prisma } from '../generated/prisma/client.js';
import { fechaLocal } from '../planes/vencimiento.js';

// Mercadería que está en camino a una sucursal (HU-02-41): todavía no es stock, así que no
// suma ni se puede vender hasta que se recibe. Hoy sale de las transferencias en tránsito;
// cuando existan las compras (MOD-03), lo que falta recibir de cada una se suma acá.
export type EnCamino = {
  productoId: string;
  // A dónde llega.
  sucursalId: string;
  sucursal: string;
  // De dónde viene.
  origen: string;
  transferenciaId: string;
  cantidad: Prisma.Decimal;
  // "2027-01-31"; null = sin indicar.
  fechaEstimada: string | null;
  atrasada: boolean;
};

type Consultas = Pick<Prisma.TransactionClient, '$queryRaw' | 'negocio'>;

// Los días van como texto y se guardan sin hora.
export const aDia = (fecha: Date | null) =>
  fecha?.toISOString().slice(0, 10) ?? null;

export const desdeDia = (dia: string | null) =>
  dia === null ? null : new Date(`${dia}T00:00:00Z`);

// Qué día es en la zona horaria de la empresa. db: el de deEmpresa().
export async function hoyDe(db: Pick<Consultas, 'negocio'>) {
  const { zonaHoraria } = await db.negocio.findFirstOrThrow({
    select: { zonaHoraria: true },
  });
  return fechaLocal(new Date(), zonaHoraria);
}

// Hasta el final del día estimado está a tiempo.
export const estaAtrasada = (fechaEstimada: string | null, hoy: string) =>
  fechaEstimada !== null && fechaEstimada < hoy;

// t: transferencias; i: transferencia_items; d y o: las sucursales de destino y de origen.
export const DESDE_EN_CAMINO = Prisma.sql`
  FROM transferencias t
  JOIN transferencia_items i ON i.transferencia_id = t.id
  JOIN sucursales d ON d.id = t.destino_id
  JOIN sucursales o ON o.id = t.origen_id`;

export const COLUMNAS_EN_CAMINO = Prisma.sql`
  d.id AS sucursalId, d.nombre AS sucursal, o.nombre AS origen,
  t.id AS transferenciaId, i.cantidad,
  DATE_FORMAT(t.fecha_estimada, '%Y-%m-%d') AS fechaEstimada`;

// Primero lo que llega antes, así las atrasadas quedan arriba. Sin fecha, al final.
export const ORDEN_EN_CAMINO = Prisma.sql`
  t.fecha_estimada IS NULL, t.fecha_estimada, t.creado_en, t.id`;

// '' = en ninguna: todavía no le asignaron sucursales.
export const enCaminoA = (negocioId: string, sucursalIds: string[]) =>
  Prisma.sql`t.negocio_id = ${negocioId} AND t.estado = 'EN_TRANSITO'
    AND t.destino_id IN (${Prisma.join(sucursalIds.length ? sucursalIds : [''])})`;

// Las entregas de esos productos que van a esas sucursales. productoIds null = de todos.
export async function buscarPorLlegar(
  db: Consultas,
  negocioId: string,
  productoIds: string[] | null,
  sucursalIds: string[],
): Promise<EnCamino[]> {
  if (productoIds?.length === 0 || !sucursalIds.length) return [];
  const entregas = await db.$queryRaw<Omit<EnCamino, 'atrasada'>[]>(Prisma.sql`
    SELECT i.producto_id AS productoId, ${COLUMNAS_EN_CAMINO}
    ${DESDE_EN_CAMINO}
    WHERE ${enCaminoA(negocioId, sucursalIds)}
      ${productoIds ? Prisma.sql`AND i.producto_id IN (${Prisma.join(productoIds)})` : Prisma.empty}
    ORDER BY ${ORDEN_EN_CAMINO}`);
  if (!entregas.length) return [];
  const hoy = await hoyDe(db);
  return entregas.map((entrega) => ({
    ...entrega,
    atrasada: estaAtrasada(entrega.fechaEstimada, hoy),
  }));
}

// Varias entregas juntas: cuánto suman y cuándo llega la primera. Recibe las de
// buscarPorLlegar(), que ya vienen ordenadas. null = no hay nada en camino.
export const resumirPorLlegar = (entregas: EnCamino[]) =>
  entregas.length
    ? {
        cantidad: Prisma.Decimal.sum(0, ...entregas.map((e) => e.cantidad)),
        entregas: entregas.length,
        fechaEstimada: entregas[0].fechaEstimada,
        atrasada: entregas.some((e) => e.atrasada),
      }
    : null;
