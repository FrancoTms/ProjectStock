import { ConflictException } from '@nestjs/common';
import { registrarActividad } from '../auditoria/registrar-actividad.js';
import type { Prisma } from '../generated/prisma/client.js';

// Lo que se muestra de la categoría de un producto.
export const DATOS_CATEGORIA = {
  id: true,
  nombre: true,
  categoriaPadre: { select: { nombre: true } },
} satisfies Prisma.CategoriaSelect;

type Categoria = Prisma.CategoriaGetPayload<{
  select: typeof DATOS_CATEGORIA;
}>;

// "Ropa › Remeras"; una principal, solo con su nombre.
export const nombreCompletoCategoria = ({
  nombre,
  categoriaPadre,
}: Pick<Categoria, 'nombre' | 'categoriaPadre'>) =>
  categoriaPadre ? `${categoriaPadre.nombre} › ${nombre}` : nombre;

// La que se eligió de una lista. Usar el `tx` de conCupo(): también atiende los
// cambios de categorías, así que no se puede eliminar mientras tanto.
export async function buscarCategoria(
  tx: Prisma.TransactionClient,
  id: string,
) {
  const categoria = await tx.categoria.findUnique({
    where: { id },
    select: { ...DATOS_CATEGORIA, categoriaPadreId: true },
  });
  if (categoria) return categoria;
  throw new ConflictException(
    'La categoría que elegiste ya no existe: elegí otra',
  );
}

// La que se escribió con su nombre, como en una importación: si no existe, se crea. La
// base compara sin distinguir mayúsculas ni tildes. Usar el `tx` de conCupo() y controlar
// antes el permiso categorias.gestionar.
export async function elegirCategoria(
  tx: Prisma.TransactionClient,
  negocioId: string,
  actorId: string,
  nombre: string,
  // null = es una principal.
  padre: { id: string; nombre: string } | null,
) {
  const existente = await tx.categoria.findFirst({
    where: { nombre, categoriaPadreId: padre?.id ?? null },
    select: { id: true, nombre: true },
  });
  if (existente) return existente;
  const creada = await tx.categoria.create({
    data: { negocioId, nombre, categoriaPadreId: padre?.id },
    select: { id: true, nombre: true },
  });
  await registrarActividad(tx, negocioId, {
    accion: 'categoria.crear',
    usuarioId: actorId,
    entidadId: creada.id,
    entidad: nombreCompletoCategoria({ nombre, categoriaPadre: padre }),
    despues: { nombre, categoriaPadre: padre?.nombre },
  });
  return creada;
}
