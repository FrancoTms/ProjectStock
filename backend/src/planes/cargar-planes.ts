import type { PrismaClient } from '../generated/prisma/client.js';
import { CATALOGO_PLANES } from './catalogo.js';

// Crea los planes que falten. Los que ya existen no se tocan, así un cambio de
// precio o de límite hecho en la base no se pisa al volver a correr el seed.
export async function cargarPlanes(prisma: PrismaClient) {
  for (const plan of CATALOGO_PLANES) {
    await prisma.plan.upsert({
      where: { codigo: plan.codigo },
      update: {},
      create: plan,
    });
  }
}
