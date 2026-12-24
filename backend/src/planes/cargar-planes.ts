import type { PrismaClient } from '../generated/prisma/client.js';
import { CATALOGO_PLANES } from './catalogo.js';

// Crea los planes que falten. Los que ya existen no se tocan, así lo que se cambió
// desde el panel de StockAI (HU-01-45) no se pisa al volver a correr el seed. Uno
// eliminado tampoco vuelve: su fila sigue en la base.
export async function cargarPlanes(prisma: PrismaClient) {
  for (const plan of CATALOGO_PLANES) {
    await prisma.plan.upsert({
      where: { codigo: plan.codigo },
      update: {},
      create: plan,
    });
  }
}
