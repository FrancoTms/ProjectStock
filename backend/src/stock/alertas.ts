import { publicarAviso } from '../avisos/publicar-aviso.js';
import { Prisma, type UnidadMedida } from '../generated/prisma/client.js';
import { textoConUnidad } from '../productos/unidades.js';
import { conVariante } from '../productos/variantes.js';

type FilaDeStock = {
  productoId: string;
  cantidad: Prisma.Decimal;
  minimo: Prisma.Decimal | null;
  alertaDesde: Date | null;
  // Llega como 0 o 1.
  alertaSinStock: number;
};

type Alerta = {
  nombre: string;
  unidadMedida: UnidadMedida;
  cantidad: Prisma.Decimal;
  minimo: Prisma.Decimal;
};

// Lo que entra en el título y en el mensaje de un aviso.
const LARGO_NOMBRE = 100;
const LARGO_MENSAJE = 500;

// Con un movimiento, abre, actualiza o resuelve la alerta de cada producto en esa
// sucursal (HU-02-36). La llama registrarMovimientos(): no hace falta llamarla aparte.
// Mientras siga activa se avisa como mucho dos veces: al llegar al mínimo y al quedarse
// sin stock.
export async function revisarAlertas(
  tx: Prisma.TransactionClient,
  negocioId: string,
  sucursalId: string,
  productoIds: string[],
) {
  // FOR UPDATE: lee lo último guardado, no lo que había al empezar la transacción.
  const filas = await tx.$queryRaw<FilaDeStock[]>(Prisma.sql`
    SELECT producto_id AS productoId, cantidad, stock_minimo AS minimo,
      alerta_desde AS alertaDesde, alerta_sin_stock AS alertaSinStock
    FROM stock
    WHERE negocio_id = ${negocioId} AND sucursal_id = ${sucursalId}
      AND producto_id IN (${Prisma.join(productoIds)})
    ORDER BY producto_id
    FOR UPDATE`);

  const porAvisar = new Map<string, FilaDeStock & { minimo: Prisma.Decimal }>();
  const resueltas: string[] = [];
  for (const fila of filas) {
    const { productoId, cantidad, minimo, alertaDesde, alertaSinStock } = fila;
    if (minimo === null || cantidad.gt(minimo)) {
      if (alertaDesde) resueltas.push(productoId);
    } else if (!alertaDesde || (cantidad.lte(0) && !alertaSinStock)) {
      porAvisar.set(productoId, { ...fila, minimo });
    }
  }
  const guardar = (ids: string[], data: Prisma.StockUpdateManyMutationInput) =>
    tx.stock.updateMany({
      where: { sucursalId, productoId: { in: ids } },
      data,
    });
  if (resueltas.length) {
    await guardar(resueltas, { alertaDesde: null, alertaSinStock: false });
  }
  if (!porAvisar.size) return;

  // Uno inactivo ya no se repone.
  const productos = await tx.producto.findMany({
    where: { id: { in: [...porAvisar.keys()] }, activo: true },
    orderBy: [{ nombre: 'asc' }, { ordenVariante: 'asc' }],
    select: { id: true, nombre: true, variante: true, unidadMedida: true },
  });
  const alertas = productos.map((p) => ({
    ...porAvisar.get(p.id)!,
    nombre: conVariante(p),
    unidadMedida: p.unidadMedida,
  }));
  const nuevas = alertas.filter((a) => !a.alertaDesde);
  const sinStock = alertas.filter((a) => a.cantidad.lte(0));
  const enMinimo = alertas.filter((a) => a.cantidad.gt(0));
  if (nuevas.length) {
    await guardar(
      nuevas.map((a) => a.productoId),
      { alertaDesde: new Date() },
    );
  }
  if (sinStock.length) {
    await guardar(
      sinStock.map((a) => a.productoId),
      { alertaSinStock: true },
    );
  }
  // Un aviso por operación y no por producto: un ajuste puede mover cientos. También
  // le llega a quien la hizo: puede ser la única persona que repone.
  for (const [grupo, uno, varios] of [
    [sinStock, 'se quedó sin stock', 'se quedaron sin stock'],
    [enMinimo, 'llegó al stock mínimo', 'llegaron al stock mínimo'],
  ] as const) {
    if (!grupo.length) continue;
    await publicarAviso(tx, negocioId, {
      tipo: 'STOCK_MINIMO',
      sucursalId,
      titulo:
        grupo.length === 1
          ? `${recortar(grupo[0].nombre)} ${uno}`
          : `${grupo.length} productos ${varios}`,
      mensaje: detalle(grupo),
    });
  }
}

// Al cambiar el mínimo, se resuelven las alertas de lo que ya no está en el mínimo o por
// debajo. No abre ninguna: eso lo hace el próximo movimiento.
export const resolverAlertas = (
  tx: Prisma.TransactionClient,
  negocioId: string,
  productoIds: string[],
  sucursalIds: string[],
) =>
  tx.$executeRaw(Prisma.sql`
    UPDATE stock
    SET alerta_desde = NULL, alerta_sin_stock = false
    WHERE negocio_id = ${negocioId}
      AND producto_id IN (${Prisma.join(productoIds)})
      AND sucursal_id IN (${Prisma.join(sucursalIds)})
      AND alerta_desde IS NOT NULL
      AND (stock_minimo IS NULL OR cantidad > stock_minimo)`);

export const recortar = (nombre: string) =>
  nombre.length > LARGO_NOMBRE
    ? `${nombre.slice(0, LARGO_NOMBRE - 1).trimEnd()}…`
    : nombre;

// "Stock actual: 3 unidades. Mínimo: 5 unidades." o, si son varios, lo de cada uno
// hasta donde entre.
function detalle(alertas: Alerta[]) {
  if (alertas.length === 1) {
    const [{ cantidad, minimo, unidadMedida }] = alertas;
    return `Stock actual: ${textoConUnidad(cantidad, unidadMedida)}. Mínimo: ${textoConUnidad(minimo, unidadMedida)}.`;
  }
  return enumerar(
    alertas.map(
      ({ nombre, cantidad, minimo, unidadMedida }) =>
        `${recortar(nombre)}: ${textoConUnidad(cantidad, unidadMedida)} (mínimo ${textoConUnidad(minimo, unidadMedida)})`,
    ),
  );
}

// Varios en el mensaje de un aviso, hasta donde entren: "uno; otro y 3 más".
export function enumerar(lineas: string[]) {
  let texto = '';
  for (const [i, contenido] of lineas.entries()) {
    const linea = `${i ? '; ' : ''}${contenido}`;
    const quedan = lineas.length - i - 1;
    const cierre = quedan ? ` y ${quedan} más` : '';
    if (texto.length + linea.length + cierre.length > LARGO_MENSAJE) {
      return `${texto} y ${quedan + 1} más`;
    }
    texto += linea;
  }
  return texto;
}
