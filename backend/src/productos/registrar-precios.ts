import { autorDe } from '../auditoria/registrar-actividad.js';
import type { OrigenPrecio, Prisma } from '../generated/prisma/client.js';
import { iguales, type Precios } from './precios.js';

type NuevosPrecios = {
  origen: OrigenPrecio;
  // Quién lo hizo; null = el sistema.
  usuarioId: string | null;
  cambios: { productoId: string; antes: Precios; despues: Precios }[];
};

// Guarda en el historial los que cambiaron de costo o de precio (HU-02-13). Va con el `tx`
// de la operación, dentro de conCupo(): si esa se deshace, el historial también, y lo
// anterior es lo que había de verdad.
export async function registrarPrecios(
  tx: Prisma.TransactionClient,
  negocioId: string,
  { origen, usuarioId, cambios }: NuevosPrecios,
) {
  const reales = cambios.filter(
    ({ antes, despues }) =>
      !iguales(antes.precioCosto, despues.precioCosto) ||
      !iguales(antes.precioVenta, despues.precioVenta),
  );
  if (!reales.length) return;
  const autor = await autorDe(tx, negocioId, usuarioId);
  // La misma para todos: son un solo cambio.
  const creadoEn = new Date();
  await tx.historialPrecio.createMany({
    data: reales.map(({ productoId, antes, despues }) => ({
      negocioId,
      productoId,
      usuarioId,
      autor,
      origen,
      costoAnterior: antes.precioCosto,
      costoNuevo: despues.precioCosto,
      precioAnterior: antes.precioVenta,
      precioNuevo: despues.precioVenta,
      creadoEn,
    })),
  });
}
