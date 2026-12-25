import type { Prisma } from './../src/generated/prisma/client.js';
import type { PrismaService } from './../src/prisma/prisma.service.js';

// Borra las empresas de un archivo de test por id. Un DELETE por nombre (que no
// tiene índice) recorre y bloquea toda la tabla negocios, y choca (deadlock)
// con las empresas que otros archivos crean en paralelo.
export async function borrarEmpresas(
  prisma: PrismaService,
  where: Prisma.NegocioWhereInput,
) {
  const ids = (
    await prisma.negocio.findMany({ where, select: { id: true } })
  ).map((negocio) => negocio.id);
  if (!ids.length) return;
  // Primero lo que usa las categorías y las marcas: la base no las borra mientras estén en uso.
  const deEllas = { negocioId: { in: ids } };
  await prisma.producto.deleteMany({ where: deEllas });
  await prisma.categoria.deleteMany({
    where: { ...deEllas, categoriaPadreId: { not: null } },
  });
  await prisma.negocio.deleteMany({ where: { id: { in: ids } } });
}
