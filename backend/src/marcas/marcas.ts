import { registrarActividad } from '../auditoria/registrar-actividad.js';
import type { Prisma } from '../generated/prisma/client.js';

// Lo que se muestra de la marca de un producto.
export const DATOS_MARCA = {
  id: true,
  nombre: true,
} satisfies Prisma.MarcaSelect;

// La que se escribió en un producto: si no existe, se crea (HU-02-07). La base compara
// sin distinguir mayúsculas ni tildes. Usar el `tx` de conCupo(): también atiende los
// cambios de marcas, así que no se repite ni se puede eliminar mientras tanto.
export async function elegirMarca(
  tx: Prisma.TransactionClient,
  negocioId: string,
  actorId: string,
  nombre: string,
) {
  const existente = await tx.marca.findFirst({
    where: { nombre },
    select: DATOS_MARCA,
  });
  if (existente) return existente;
  const creada = await tx.marca.create({
    data: { negocioId, nombre },
    select: DATOS_MARCA,
  });
  await registrarActividad(tx, negocioId, {
    accion: 'marca.crear',
    usuarioId: actorId,
    entidadId: creada.id,
    entidad: creada.nombre,
    despues: { nombre: creada.nombre },
  });
  return creada;
}
