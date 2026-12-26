import { Prisma, type TipoMovimiento } from '../generated/prisma/client.js';

// Los que se cargan a mano (HU-02-30). Los demás se corrigen desde su operación.
const MANUALES: TipoMovimiento[] = ['AJUSTE', 'MERMA'];

// Un ajuste de un recuento no: sale de aprobarlo. Una merma de una transferencia tampoco:
// es lo que no llegó (HU-02-32).
export const esManual = (movimiento: {
  tipo: TipoMovimiento;
  recuentoId: string | null;
  transferenciaId: string | null;
}) =>
  MANUALES.includes(movimiento.tipo) &&
  !movimiento.recuentoId &&
  !movimiento.transferenciaId;

// Si el movimiento m se anuló. Donde se sumen o se cuenten, esos no van.
export const ESTA_ANULADO = Prisma.sql`EXISTS (
  SELECT 1 FROM movimientos_stock a
  WHERE a.anula_id = m.id AND a.negocio_id = m.negocio_id)`;
