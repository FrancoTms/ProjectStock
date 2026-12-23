import type { Prisma } from './../src/generated/prisma/client.js';
import type { PrismaService } from './../src/prisma/prisma.service.js';

// Borra los usuarios de un archivo de test por id. Un DELETE con
// `endsWith` (LIKE '%...') no usa el índice del correo: recorre y bloquea toda
// la tabla usuarios y choca (deadlock) con los otros archivos que corren en
// paralelo. Mismo problema que borrarEmpresas().
export async function borrarUsuarios(
  prisma: PrismaService,
  where: Prisma.UsuarioWhereInput,
) {
  const ids = (
    await prisma.usuario.findMany({ where, select: { id: true } })
  ).map((usuario) => usuario.id);
  if (ids.length) {
    await prisma.usuario.deleteMany({ where: { id: { in: ids } } });
  }
}
