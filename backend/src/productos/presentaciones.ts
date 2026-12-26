import type { Prisma, UnidadMedida } from '../generated/prisma/client.js';
import { ABREVIATURAS, textoCantidad } from './unidades.js';

// Los bultos en los que viene un producto (HU-02-09).

export const PRESENTACIONES = {
  orderBy: [{ unidades: 'asc' }, { nombre: 'asc' }, { id: 'asc' }],
  select: {
    id: true,
    nombre: true,
    unidades: true,
    codigoBarras: { select: { codigo: true } },
  },
} satisfies Prisma.Producto$presentacionesArgs;

type Presentacion = Prisma.PresentacionGetPayload<{
  select: typeof PRESENTACIONES.select;
}>;

export const aPresentacion = ({ codigoBarras, ...datos }: Presentacion) => ({
  ...datos,
  codigoBarras: codigoBarras?.codigo ?? null,
});

// "Caja x 12", "Bolsa x 25 kg".
export const nombrePresentacion = (
  { nombre, unidades }: { nombre: string; unidades: Prisma.Decimal | number },
  unidad: UnidadMedida,
) =>
  `${nombre} x ${textoCantidad(unidades)}${unidad === 'UNIDAD' ? '' : ` ${ABREVIATURAS[unidad]}`}`;
