import type { Prisma } from '../generated/prisma/client.js';
import { TIPOS_DE_AVISO, type TipoAviso } from './tipos.js';

type NuevoAviso = {
  tipo: TipoAviso;
  titulo: string;
  mensaje: string;
  // Si el aviso es de una sucursal, solo lo recibe quien trabaja en ella.
  sucursalId?: string;
  // Quien provocó el aviso: no hace falta contarle lo que acaba de hacer.
  excepto?: string;
};

// Crea un aviso para los usuarios activos de la empresa que tienen el permiso del
// tipo y acceso a la sucursal. Va con el `tx` de la operación que lo origina: si
// esa se deshace, el aviso también.
export async function publicarAviso(
  tx: Prisma.TransactionClient,
  negocioId: string,
  { tipo, titulo, mensaje, sucursalId, excepto }: NuevoAviso,
) {
  const { permiso } = TIPOS_DE_AVISO[tipo];
  const destinatarios = await tx.usuario.findMany({
    where: {
      negocioId,
      activo: true,
      ...(excepto && { id: { not: excepto } }),
      // El Dueño tiene todos los permisos, aunque no figuren en su rol.
      rol: {
        OR: [
          { clave: 'DUENO' },
          { permisos: { some: { permiso: { codigo: permiso } } } },
        ],
      },
      ...(sucursalId && {
        OR: [
          { rol: { esAdministrador: true } },
          { sucursales: { some: { sucursalId } } },
        ],
      }),
    },
    select: { id: true },
  });
  if (!destinatarios.length) return;

  const { id: avisoId } = await tx.aviso.create({
    data: { negocioId, sucursalId, tipo, titulo, mensaje },
    select: { id: true },
  });
  await tx.avisoUsuario.createMany({
    data: destinatarios.map(({ id }) => ({
      avisoId,
      usuarioId: id,
      negocioId,
    })),
  });
}
