import { randomUUID } from 'node:crypto';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { autorDe } from '../auditoria/registrar-actividad.js';
import {
  type MotivoMovimiento,
  Prisma,
  type TipoMovimiento,
} from '../generated/prisma/client.js';
import { fechaLocal } from '../planes/vencimiento.js';
import { textoCantidad } from '../productos/unidades.js';
import { conVariante } from '../productos/variantes.js';
import { revisarAlertas } from './alertas.js';
import type { DetalleBulto } from './bultos.js';
import { abrirLotes, type CantidadDeLote } from './lotes.js';
import { reservadoEn } from './reservas.js';

type NuevosMovimientos = {
  tipo: TipoMovimiento;
  sucursalId: string;
  // Quién lo hizo; null = el sistema.
  usuarioId: string | null;
  // Solo en los que se cargan a mano.
  motivo?: MotivoMovimiento;
  observacion?: string | null;
  // La operación que los originó, para abrirla desde el historial.
  transferenciaId?: string;
  recuentoId?: string;
  // El movimiento que se anula (HU-02-30): va con uno solo.
  anulaId?: string;
  // true = no puede salir más de lo que hay, aunque la empresa permita el stock negativo.
  exigirDisponible?: boolean;
  // true = lo que entra sin decir de qué lote es queda sin lote (HU-02-39). Solo donde no
  // se puede preguntar: si no, un producto con control de vencimiento lo exige.
  permitirSinLote?: boolean;
  // true = lo vencido no puede salir (HU-02-40): lo tienen que mandar las ventas.
  sinVencidos?: boolean;
  // true = lo reservado para clientes no cuenta como disponible (HU-02-42): lo mandan las
  // transferencias y lo tienen que mandar las ventas. Lo que corrige el stock (ajustes,
  // mermas, recuentos) no: dice lo que pasó de verdad.
  respetarReservas?: boolean;
  // + entra, - sale. costoUnitario: el de ese momento, solo en las mermas. tipo y motivo:
  // si son distintos de los de la operación.
  movimientos: {
    productoId: string;
    cantidad: Prisma.Decimal | number;
    costoUnitario?: Prisma.Decimal | null;
    // Si se cargó por bulto (HU-02-09): la cantidad ya va en unidades.
    detalleBulto?: DetalleBulto;
    tipo?: TipoMovimiento;
    motivo?: MotivoMovimiento;
    // De qué lotes es (HU-02-39), en los productos con control de vencimiento; en los demás
    // no se usa. Al entrar tienen que sumar la cantidad. Al salir son los que se prefieren.
    lotes?: CantidadDeLote[] | null;
    // Al salir, todo de ese lote. Sin ninguno de los dos, sale primero lo que vence antes.
    loteId?: string | null;
  }[];
};

// Bloquea el stock de esos productos en una sucursal y devuelve cuánto hay de cada
// uno. Si dos operaciones los mueven a la vez, la segunda espera y parte de lo que
// dejó la primera. Tiene que ser la primera consulta de la transacción: la primera
// lectura común fija lo que ven las demás.
export async function bloquearStock(
  tx: Prisma.TransactionClient,
  negocioId: string,
  sucursalId: string,
  productoIds: string[],
) {
  const ids = [...new Set(productoIds)];
  // Siempre en el mismo orden, para que dos operaciones no se traben entre sí.
  const filas = await tx.$queryRaw<
    { productoId: string; cantidad: Prisma.Decimal }[]
  >(Prisma.sql`
    SELECT producto_id AS productoId, cantidad
    FROM stock
    WHERE negocio_id = ${negocioId} AND sucursal_id = ${sucursalId}
      AND producto_id IN (${Prisma.join(ids)})
    ORDER BY producto_id
    FOR UPDATE`);
  // De otra empresa, inexistente o el que agrupa variantes, que no lleva stock.
  if (filas.length !== ids.length) throw productoNoDisponible();
  return new Map(filas.map((fila) => [fila.productoId, fila.cantidad]));
}

export const productoNoDisponible = () =>
  new NotFoundException(
    'Alguno de los productos elegidos ya no está disponible',
  );

// Regla de stock negativo de la empresa (HU-02-28): si no lo permite, rechaza la
// operación e informa cuánto hay.
async function exigirAlcance(
  tx: Prisma.TransactionClient,
  negocioId: string,
  sucursalId: string,
  // De los que no alcanzan, cuánto había y cuánto de eso está reservado.
  faltantes: Map<string, { hay: Prisma.Decimal; reservado: Prisma.Decimal }>,
  exigirDisponible: boolean,
) {
  const { stockNegativo } = await tx.negocio.findUniqueOrThrow({
    where: { id: negocioId },
    select: { stockNegativo: true },
  });
  if (stockNegativo === 'PERMITIR_CON_AVISO' && !exigirDisponible) return;
  const sucursal = await tx.sucursal.findUniqueOrThrow({
    where: { id: sucursalId },
    select: { nombre: true },
  });
  const productos = await tx.producto.findMany({
    where: { id: { in: [...faltantes.keys()] } },
    orderBy: [{ nombre: 'asc' }, { ordenVariante: 'asc' }],
    select: { id: true, nombre: true, variante: true },
  });
  const detalle = productos.map((p) => {
    const { hay, reservado } = faltantes.get(p.id)!;
    const aparte = reservado.isZero()
      ? ''
      : `, con ${textoCantidad(reservado)} en reservas`;
    return `${conVariante(p)} (hay ${textoCantidad(hay)}${aparte})`;
  });
  throw new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    codigo: 'STOCK_INSUFICIENTE',
    faltantes: productos.map(({ id }) => {
      const { hay, reservado } = faltantes.get(id)!;
      return {
        productoId: id,
        disponible: hay.minus(reservado),
        // Solo si hay algo reservado.
        reservado: reservado.isZero() ? undefined : reservado,
      };
    }),
    message: `No hay stock suficiente en ${sucursal.nombre}: ${detalle.join(', ')}`,
  });
}

// Qué día es para la empresa. Con el tx común, que no filtra solo por empresa.
async function hoyEn(tx: Prisma.TransactionClient, negocioId: string) {
  const { zonaHoraria } = await tx.negocio.findUniqueOrThrow({
    where: { id: negocioId },
    select: { zonaHoraria: true },
  });
  return fechaLocal(new Date(), zonaHoraria);
}

// Única forma de cambiar el stock (HU-02-24): guarda los movimientos y la cantidad
// que dejan. Va con el `tx` de la operación (venta, ajuste…): si esa se deshace, el
// stock también. No controla permisos ni unidades de medida.
// Aplica la regla de stock negativo: si no alcanza, rechaza la operación o, si la
// empresa lo permite, devuelve los productos que quedaron en negativo para avisarlo.
// Con respetarReservas, tampoco alcanza si hay que usar lo reservado (HU-02-42).
// En los productos con control de vencimiento, reparte cada uno entre sus lotes (HU-02-39).
// También abre y resuelve las alertas de stock mínimo (HU-02-36).
export async function registrarMovimientos(
  tx: Prisma.TransactionClient,
  negocioId: string,
  {
    tipo,
    sucursalId,
    usuarioId,
    motivo,
    observacion,
    transferenciaId,
    recuentoId,
    anulaId,
    exigirDisponible = false,
    permitirSinLote = false,
    sinVencidos = false,
    respetarReservas = false,
    movimientos,
  }: NuevosMovimientos,
): Promise<{
  enNegativo: string[];
  // Los que ya no alcanzan para lo reservado. Solo con respetarReservas.
  sinReserva: string[];
}> {
  if (!movimientos.length) return { enNegativo: [], sinReserva: [] };
  const stock = await bloquearStock(
    tx,
    negocioId,
    sucursalId,
    movimientos.map((m) => m.productoId),
  );
  const habia = new Map(stock);
  const autor = await autorDe(tx, negocioId, usuarioId);

  const ahora = Date.now();
  const veces = new Map<string, number>();
  const filas = movimientos.map((movimiento) => {
    const { productoId, cantidad, costoUnitario } = movimiento;
    // Un producto puede venir más de una vez: cada una parte de la anterior, y en el
    // historial va después.
    const vez = veces.get(productoId) ?? 0;
    veces.set(productoId, vez + 1);
    const stockResultante = stock.get(productoId)!.plus(cantidad);
    stock.set(productoId, stockResultante);
    return {
      id: randomUUID(),
      negocioId,
      productoId,
      sucursalId,
      usuarioId,
      autor,
      tipo: movimiento.tipo ?? tipo,
      cantidad,
      stockResultante,
      motivo: movimiento.motivo ?? motivo,
      observacion,
      costoUnitario,
      bultos: movimiento.detalleBulto?.bultos,
      presentacion: movimiento.detalleBulto?.presentacion,
      transferenciaId,
      recuentoId,
      anulaId,
      creadoEn: new Date(ahora + vez),
    };
  });
  const reservadoDe = respetarReservas
    ? await reservadoEn(
        tx,
        negocioId,
        [...stock.keys()],
        sucursalId,
        await hoyEn(tx, negocioId),
      )
    : () => new Prisma.Decimal(0);
  // Una entrada siempre se acepta, aunque no alcance a salir del negativo.
  const quedanDebajoDe = (piso: (id: string) => Prisma.Decimal | number) =>
    [...stock]
      .filter(([id, queda]) => queda.lt(piso(id)) && queda.lt(habia.get(id)!))
      .map(([id]) => id);
  const enNegativo = quedanDebajoDe(() => 0);
  const noAlcanzan = quedanDebajoDe(reservadoDe);
  if (noAlcanzan.length) {
    await exigirAlcance(
      tx,
      negocioId,
      sucursalId,
      new Map(
        noAlcanzan.map((id) => [
          id,
          { hay: habia.get(id)!, reservado: reservadoDe(id) },
        ]),
      ),
      exigirDisponible,
    );
  }
  const libro = await abrirLotes(tx, negocioId, sucursalId, habia);
  const sinVencidosAl = sinVencidos ? await hoyEn(tx, negocioId) : null;
  const porLote = movimientos.flatMap(
    ({ productoId, cantidad, lotes, loteId }, i) =>
      libro
        .mover(productoId, cantidad, {
          lotes,
          loteId,
          permitirSinLote,
          sinVencidosAl,
        })
        .map((lote) => ({ ...lote, movimientoId: filas[i].id, negocioId })),
  );
  await tx.movimientoStock.createMany({ data: filas });
  await libro.guardar();
  if (porLote.length) await tx.movimientoLote.createMany({ data: porLote });

  const cantidades = [...stock].map(
    ([productoId, cantidad]) => Prisma.sql`WHEN ${productoId} THEN ${cantidad}`,
  );
  await tx.$executeRaw(Prisma.sql`
    UPDATE stock
    SET cantidad = CASE producto_id ${Prisma.join(cantidades, ' ')} END
    WHERE negocio_id = ${negocioId} AND sucursal_id = ${sucursalId}
      AND producto_id IN (${Prisma.join([...stock.keys()])})`);
  await revisarAlertas(tx, negocioId, sucursalId, [...stock.keys()]);
  return {
    enNegativo,
    sinReserva: noAlcanzan.filter((id) => reservadoDe(id).gt(0)),
  };
}
