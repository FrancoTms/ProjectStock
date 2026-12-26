import { ConflictException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { nombrePresentacion } from './presentaciones.js';
import { clave, conVariante } from './variantes.js';

// El SKU y el código de barras, que no se repiten en la empresa. Todo esto va dentro
// de conCupo(), que atiende de a una las altas y las ediciones.

// combinacion: la posición de la variante en el pedido; sin ella, es del producto.
export type Identificador = { valor: string; combinacion?: number };

// Con el código, la pantalla marca el campo que hay que corregir y, si es de una
// variante, en cuál.
const repetido = (
  codigo: 'SKU_REPETIDO' | 'CODIGO_BARRAS_REPETIDO',
  message: string,
  { combinacion }: Identificador,
) =>
  new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    codigo,
    message,
    combinacion,
  });

export const identificadoresSku = (
  propio: string | null | undefined,
  combinaciones: { sku?: string | null }[],
): Identificador[] =>
  [
    { valor: propio },
    ...combinaciones.map(({ sku }, combinacion) => ({
      valor: sku,
      combinacion,
    })),
  ].filter((i): i is Identificador => !!i.valor);

// Un producto o una variante puede tener varios códigos (HU-02-19).
export const identificadoresCodigo = (
  propios: string[] | undefined,
  combinaciones: { codigosBarras?: string[] }[],
): Identificador[] => [
  ...(propios ?? []).map((valor) => ({ valor })),
  ...combinaciones.flatMap(({ codigosBarras = [] }, combinacion) =>
    codigosBarras.map((valor) => ({ valor, combinacion })),
  ),
];

// El segundo de dos iguales en el mismo pedido.
const segundoIgual = (lista: Identificador[]) => {
  const vistos = new Set<string>();
  return lista.find(({ valor }) => {
    if (vistos.has(clave(valor))) return true;
    vistos.add(clave(valor));
    return false;
  });
};

export function exigirSkusDistintos(skus: Identificador[]) {
  const igual = segundoIgual(skus);
  if (!igual) return;
  throw repetido('SKU_REPETIDO', `El SKU ${igual.valor} está repetido`, igual);
}

export function exigirCodigosDistintos(codigos: Identificador[]) {
  const igual = segundoIgual(codigos);
  if (!igual) return;
  throw repetido(
    'CODIGO_BARRAS_REPETIDO',
    `El código de barras ${igual.valor} está repetido`,
    igual,
  );
}

// propios: el producto que se edita y sus variantes, que pueden conservar los suyos o
// pasárselos entre sí.
export async function exigirSkusLibres(
  tx: Prisma.TransactionClient,
  skus: Identificador[],
  propios: string[] = [],
) {
  if (!skus.length) return;
  const otro = await tx.producto.findFirst({
    where: { sku: { in: skus.map((s) => s.valor) }, id: { notIn: propios } },
    select: { nombre: true, variante: true, sku: true },
  });
  if (!otro) return;
  throw repetido(
    'SKU_REPETIDO',
    `Ese SKU ya lo usa "${conVariante(otro)}"`,
    skus.find((s) => clave(s.valor) === clave(otro.sku)) ?? skus[0],
  );
}

// El primero de esos códigos que tiene otro producto activo, y en cuál está.
export const codigoEnUso = (
  tx: Prisma.TransactionClient,
  codigos: string[],
  propios: string[],
) =>
  tx.codigoBarras.findFirst({
    where: {
      codigo: { in: codigos },
      productoId: { notIn: propios },
      producto: { activo: true },
    },
    select: {
      codigo: true,
      producto: { select: { nombre: true, variante: true, sku: true } },
    },
  });

export async function exigirCodigosLibres(
  tx: Prisma.TransactionClient,
  codigos: Identificador[],
  propios: string[] = [],
) {
  if (!codigos.length) return;
  const otro = await codigoEnUso(
    tx,
    codigos.map((c) => c.valor),
    propios,
  );
  if (!otro) return;
  throw repetido(
    'CODIGO_BARRAS_REPETIDO',
    `El código de barras ${otro.codigo} ya lo usa "${conVariante(otro.producto)}" (SKU ${otro.producto.sku})`,
    codigos.find((c) => clave(c.valor) === clave(otro.codigo)) ?? codigos[0],
  );
}

// Dentro de un mismo producto, con sus variantes, un código tampoco se repite: ni en otra
// presentación (HU-02-09) ni en el producto suelto, aunque esté inactivo.
export async function exigirCodigosSinUsarEn(
  tx: Prisma.TransactionClient,
  codigos: Identificador[],
  // El producto que agrupa o el simple.
  productoId: string,
  // En la edición: los demás códigos se controlan con lo que se está guardando.
  { soloPresentaciones = false } = {},
) {
  if (!codigos.length) return;
  const otro = await tx.codigoBarras.findFirst({
    where: {
      codigo: { in: codigos.map((c) => c.valor) },
      producto: { OR: [{ id: productoId }, { productoPadreId: productoId }] },
      ...(soloPresentaciones && { presentacionId: { not: null } }),
    },
    select: {
      codigo: true,
      producto: {
        select: { nombre: true, variante: true, unidadMedida: true },
      },
      presentacion: { select: { nombre: true, unidades: true } },
    },
  });
  if (!otro) return;
  const { codigo, producto, presentacion } = otro;
  throw repetido(
    'CODIGO_BARRAS_REPETIDO',
    `El código de barras ${codigo} ya lo usa "${conVariante(producto)}"` +
      (presentacion
        ? ` en ${nombrePresentacion(presentacion, producto.unidadMedida)}`
        : ''),
    codigos.find((c) => clave(c.valor) === clave(codigo)) ?? codigos[0],
  );
}

// Sigue al número más alto que ya haya con esta forma, aunque lo hayan escrito a
// mano: P-00001, P-00002…
export const siguienteSku = async (
  tx: Prisma.TransactionClient,
  negocioId: string,
) => skuNumero((await ultimoNumeroSku(tx, negocioId)) + 1);

export const skuNumero = (numero: number) =>
  `P-${String(numero).padStart(5, '0')}`;

export async function ultimoNumeroSku(
  tx: Prisma.TransactionClient,
  negocioId: string,
) {
  const [{ ultimo }] = await tx.$queryRaw<{ ultimo: bigint | null }[]>`
    SELECT MAX(CAST(SUBSTRING(sku, 3) AS UNSIGNED)) AS ultimo
    FROM productos
    WHERE negocio_id = ${negocioId} AND sku REGEXP '^P-[0-9]{1,9}$'`;
  return Number(ultimo ?? 0);
}

// Las claves que no puede tomar un SKU generado para una variante de `skuProducto`.
export async function skusEnUso(
  tx: Prisma.TransactionClient,
  skuProducto: string,
  elegidos: string[],
  propios: string[] = [],
) {
  const enUso = await tx.producto.findMany({
    where: {
      // Uno largo se recorta para que entren los valores.
      sku: { startsWith: skuProducto.slice(0, 10) },
      id: { notIn: propios },
    },
    select: { sku: true },
  });
  return new Set([...enUso.map((p) => p.sku), ...elegidos].map(clave));
}

// La base iguala algunos símbolos que clave() distingue, como los emojis.
export function siSonCasiIguales(error: unknown): never {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  ) {
    throw new ConflictException(
      'Hay variantes con valores o SKU casi iguales: escribilos distinto',
    );
  }
  throw error;
}
