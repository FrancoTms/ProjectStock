import { NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { nombrePresentacion } from './presentaciones.js';

const DATOS = {
  id: true,
  sku: true,
  nombre: true,
  variante: true,
  unidadMedida: true,
  controlaVencimiento: true,
  activo: true,
  conVariantes: true,
  productoPadreId: true,
} satisfies Prisma.ProductoSelect;

const UNA = new Prisma.Decimal(1);

// El producto o la variante que tiene exactamente ese código de barras o, si ninguno lo
// tiene, ese SKU, para los que llevan una etiqueta propia (HU-02-20). Un código puede
// repetirse en productos inactivos: va primero el activo y, si no hay, el último que se
// modificó. Quien llama decide qué hacer con uno inactivo o que agrupa variantes.
// Si el código es de una presentación (HU-02-09), `unidades` es cuánto trae: lo que suma
// cada escaneo.
export async function buscarPorCodigo(
  db: Pick<Prisma.TransactionClient, 'producto'>,
  codigo: string,
) {
  const orderBy = [
    { activo: 'desc' },
    { actualizadoEn: 'desc' },
  ] satisfies Prisma.ProductoOrderByWithRelationInput[];
  const conCodigo = await db.producto.findFirst({
    where: { codigosBarras: { some: { codigo } } },
    orderBy,
    select: {
      ...DATOS,
      codigosBarras: {
        where: { codigo },
        select: { presentacion: { select: { nombre: true, unidades: true } } },
      },
    },
  });
  if (conCodigo) {
    const { codigosBarras, ...producto } = conCodigo;
    const presentacion = codigosBarras[0]?.presentacion;
    return {
      ...producto,
      unidades: presentacion?.unidades ?? UNA,
      presentacion: presentacion
        ? nombrePresentacion(presentacion, producto.unidadMedida)
        : null,
    };
  }
  const conSku = await db.producto.findFirst({
    where: { sku: codigo },
    orderBy,
    select: DATOS,
  });
  if (conSku) return { ...conSku, unidades: UNA, presentacion: null };
  // Con el código, la pantalla ofrece crear el producto.
  throw new NotFoundException({
    statusCode: 404,
    error: 'Not Found',
    codigo: 'CODIGO_SIN_PRODUCTO',
    message: `Ningún producto tiene el código ${codigo}`,
  });
}
