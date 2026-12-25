import { NotFoundException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';

const DATOS = {
  id: true,
  sku: true,
  nombre: true,
  variante: true,
  unidadMedida: true,
  activo: true,
  conVariantes: true,
  productoPadreId: true,
} satisfies Prisma.ProductoSelect;

// El producto o la variante que tiene exactamente ese código de barras o, si ninguno lo
// tiene, ese SKU, para los que llevan una etiqueta propia (HU-02-20). Un código puede
// repetirse en productos inactivos: va primero el activo y, si no hay, el último que se
// modificó. Quien llama decide qué hacer con uno inactivo o que agrupa variantes.
export async function buscarPorCodigo(
  db: Pick<Prisma.TransactionClient, 'producto'>,
  codigo: string,
) {
  const orderBy = [
    { activo: 'desc' },
    { actualizadoEn: 'desc' },
  ] satisfies Prisma.ProductoOrderByWithRelationInput[];
  const producto =
    (await db.producto.findFirst({
      where: { codigosBarras: { some: { codigo } } },
      orderBy,
      select: DATOS,
    })) ??
    (await db.producto.findFirst({
      where: { sku: codigo },
      orderBy,
      select: DATOS,
    }));
  if (producto) return producto;
  // Con el código, la pantalla ofrece crear el producto.
  throw new NotFoundException({
    statusCode: 404,
    error: 'Not Found',
    codigo: 'CODIGO_SIN_PRODUCTO',
    message: `Ningún producto tiene el código ${codigo}`,
  });
}
