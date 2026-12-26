import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma, type UnidadMedida } from '../generated/prisma/client.js';
import {
  errorDeCantidad,
  textoCantidad,
  textoConUnidad,
} from '../productos/unidades.js';
import { clave, conVariante } from '../productos/variantes.js';
import { aDia, desdeDia, hoyDe } from './por-llegar.js';

// Lotes y vencimientos (HU-02-39). En un producto con control de vencimiento, el stock de
// cada sucursal es la suma de sus lotes y de lo que está sin lote: lo que había antes de
// activarlo, lo que sobró en un recuento o lo que quedó en negativo. Eso último no se
// guarda aparte: es la diferencia entre stock.cantidad y los lotes.

// Lo que entra o sale de un lote. La cantidad, siempre positiva y en la unidad del producto.
export type CantidadDeLote = {
  codigo: string;
  // "2027-01-31".
  vencimiento: string;
  cantidad: Prisma.Decimal | number;
};

// En lugar del id de un lote, para sacar de lo que no tiene.
export const SIN_LOTE = 'SIN_LOTE';

type Lote = {
  id: string;
  productoId: string;
  codigo: string;
  vencimiento: string;
  cantidad: Prisma.Decimal;
};

type Cuenta = {
  nombre: string;
  unidadMedida: UnidadMedida;
  // Primero el que vence antes.
  lotes: Lote[];
  sinLote: Prisma.Decimal;
};

type Opciones = {
  // En una entrada, a cuáles va. En una salida, de cuáles se prefiere sacar; [] = de lo que
  // está sin lote. Sin indicar, sale primero lo que vence antes.
  lotes?: CantidadDeLote[] | null;
  // Solo en una salida: todo de ese (o SIN_LOTE), sin tocar los demás.
  loteId?: string | null;
  // En una salida, el día de hoy si lo vencido no puede salir (HU-02-40).
  sinVencidosAl?: string | null;
  // En una entrada, true = lo que no dice de qué lote es queda sin lote.
  permitirSinLote?: boolean;
};

export const textoDia = (dia: string) => dia.split('-').reverse().join('/');

const textoLote = ({ codigo, vencimiento }: CantidadDeLote | Lote) =>
  `${codigo} (vence ${textoDia(vencimiento)})`;

const esElMismo = (a: CantidadDeLote | Lote, b: CantidadDeLote | Lote) =>
  clave(a.codigo) === clave(b.codigo) && a.vencimiento === b.vencimiento;

export const sumarLotes = (
  lotes: { cantidad: Prisma.Decimal | number }[],
): Prisma.Decimal =>
  Prisma.Decimal.sum(0, ...lotes.map(({ cantidad }) => cantidad));

const menor = (a: Prisma.Decimal | number, b: Prisma.Decimal | number) =>
  Prisma.Decimal.min(a, b);

const rechazar = (codigo: string, productoId: string, message: string) =>
  new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    codigo,
    productoId,
    message,
  });

// Los lotes de esos productos en una sucursal, para moverlos. Se llama con su stock ya
// bloqueado: recibe cuánto había de cada uno. Los que no controlan vencimiento no están.
export async function abrirLotes(
  tx: Prisma.TransactionClient,
  negocioId: string,
  sucursalId: string,
  stock: Map<string, Prisma.Decimal>,
) {
  const productos = await tx.producto.findMany({
    where: { id: { in: [...stock.keys()] }, controlaVencimiento: true },
    select: { id: true, nombre: true, variante: true, unidadMedida: true },
  });
  // FOR UPDATE: lee lo último guardado, no lo que había al empezar la transacción.
  const filas = productos.length
    ? await tx.$queryRaw<Lote[]>(Prisma.sql`
        SELECT id, producto_id AS productoId, codigo,
          DATE_FORMAT(vencimiento, '%Y-%m-%d') AS vencimiento, cantidad
        FROM lotes
        WHERE negocio_id = ${negocioId} AND sucursal_id = ${sucursalId}
          AND producto_id IN (${Prisma.join(productos.map((p) => p.id))})
        ORDER BY producto_id, vencimiento, creado_en, id
        FOR UPDATE`)
    : [];
  const deProducto = new Map<string, Lote[]>();
  for (const lote of filas) {
    const suyos = deProducto.get(lote.productoId);
    if (suyos) suyos.push(lote);
    else deProducto.set(lote.productoId, [lote]);
  }
  const cuentas = new Map<string, Cuenta>(
    productos.map((p) => {
      const lotes = deProducto.get(p.id) ?? [];
      return [
        p.id,
        {
          nombre: conVariante(p),
          unidadMedida: p.unidadMedida,
          lotes,
          sinLote: stock.get(p.id)!.minus(sumarLotes(lotes)),
        },
      ];
    }),
  );
  const nuevos = new Set<Lote>();
  const cambiados = new Set<Lote>();

  // El que tiene ese código y esa fecha. Si todavía no existe, se crea al guardar.
  const elegir = (
    productoId: string,
    { lotes }: Cuenta,
    pedido: CantidadDeLote,
  ) => {
    const existente = lotes.find((l) => esElMismo(l, pedido));
    if (existente) return existente;
    const lote: Lote = {
      id: randomUUID(),
      productoId,
      codigo: pedido.codigo,
      vencimiento: pedido.vencimiento,
      cantidad: new Prisma.Decimal(0),
    };
    const despues = lotes.findIndex((l) => l.vencimiento > lote.vencimiento);
    lotes.splice(despues < 0 ? lotes.length : despues, 0, lote);
    nuevos.add(lote);
    return lote;
  };
  const sumar = (lote: Lote, cantidad: Prisma.Decimal) => {
    lote.cantidad = lote.cantidad.plus(cantidad);
    cambiados.add(lote);
  };

  const entrar = (
    productoId: string,
    cuenta: Cuenta,
    cantidad: Prisma.Decimal,
    { lotes, permitirSinLote }: Opciones,
  ) => {
    if (!permitirSinLote) exigirLotes(productoId, cuenta, cantidad, lotes);
    const pedidos = [...(lotes ?? [])].sort((a, b) =>
      a.vencimiento.localeCompare(b.vencimiento),
    );
    cuenta.sinLote = cuenta.sinLote.plus(cantidad).minus(sumarLotes(pedidos));
    return pedidos.flatMap((pedido) => {
      let entra = new Prisma.Decimal(pedido.cantidad);
      // Si estaba en negativo, una parte ya había salido: cubre eso y no queda en el lote.
      if (cuenta.sinLote.lt(0)) {
        const cubre = menor(entra, cuenta.sinLote.negated());
        entra = entra.minus(cubre);
        cuenta.sinLote = cuenta.sinLote.plus(cubre);
      }
      if (entra.isZero()) return [];
      const lote = elegir(productoId, cuenta, pedido);
      sumar(lote, entra);
      return { loteId: lote.id, cantidad: entra };
    });
  };

  const salir = (
    productoId: string,
    cuenta: Cuenta,
    cantidad: Prisma.Decimal,
    { lotes: preferidos, loteId, sinVencidosAl }: Opciones,
  ) => {
    const salidas: { loteId: string; cantidad: Prisma.Decimal }[] = [];
    let falta = cantidad;
    // Ese día todavía sirve.
    const vencido = (lote: Lote) =>
      !!sinVencidosAl && lote.vencimiento < sinVencidosAl;
    const sacar = (lote: Lote, hasta: Prisma.Decimal | number) => {
      const sale = menor(menor(lote.cantidad, hasta), falta);
      if (sale.lte(0)) return;
      falta = falta.minus(sale);
      sumar(lote, sale.negated());
      const anterior = salidas.find((s) => s.loteId === lote.id);
      if (anterior) anterior.cantidad = anterior.cantidad.minus(sale);
      else salidas.push({ loteId: lote.id, cantidad: sale.negated() });
    };

    if (loteId) {
      const lote = cuenta.lotes.find((l) => l.id === loteId);
      if (loteId !== SIN_LOTE && !lote) {
        throw rechazar(
          'LOTE_NO_DISPONIBLE',
          productoId,
          `${cuenta.nombre}: el lote elegido ya no está disponible. Elegí otro`,
        );
      }
      if (lote && vencido(lote)) {
        throw rechazar(
          'LOTE_VENCIDO',
          productoId,
          `${cuenta.nombre}: el lote ${lote.codigo} venció el ${textoDia(lote.vencimiento)} y no se puede vender`,
        );
      }
      const hay = lote ? lote.cantidad : cuenta.sinLote;
      if (hay.lt(cantidad)) {
        throw rechazar(
          'LOTE_INSUFICIENTE',
          productoId,
          `${cuenta.nombre}: ${lote ? `en el lote ${textoLote(lote)}` : 'sin lote'} hay ${textoConUnidad(Prisma.Decimal.max(hay, 0), cuenta.unidadMedida)}`,
        );
      }
      if (lote) sacar(lote, cantidad);
      else cuenta.sinLote = cuenta.sinLote.minus(cantidad);
      return salidas;
    }
    if (preferidos) {
      for (const pedido of preferidos) {
        const lote = cuenta.lotes.find((l) => esElMismo(l, pedido));
        if (lote && !vencido(lote)) sacar(lote, pedido.cantidad);
      }
      // Lo que no era de ningún lote sale de lo que sigue así.
      const suelto = menor(
        Prisma.Decimal.max(cuenta.sinLote, 0),
        menor(falta, cantidad.minus(sumarLotes(preferidos))),
      );
      if (suelto.gt(0)) {
        cuenta.sinLote = cuenta.sinLote.minus(suelto);
        falta = falta.minus(suelto);
      }
    }
    for (const lote of cuenta.lotes) if (!vencido(lote)) sacar(lote, falta);
    const suelto = Prisma.Decimal.max(cuenta.sinLote, 0);
    if (
      falta.gt(suelto) &&
      cuenta.lotes.some((l) => vencido(l) && l.cantidad.gt(0))
    ) {
      throw rechazar(
        'LOTE_VENCIDO',
        productoId,
        `${cuenta.nombre}: sin vencer hay ${textoConUnidad(cantidad.minus(falta).plus(suelto), cuenta.unidadMedida)}. Lo vencido no se puede vender`,
      );
    }
    // Lo que está sin lote va al final. Si tampoco alcanza, queda en negativo.
    cuenta.sinLote = cuenta.sinLote.minus(falta);
    return salidas;
  };

  return {
    // Reparte un movimiento (+ entra, - sale) y devuelve qué se movió de cada lote. Si no
    // llega a la cantidad, el resto fue sin lote.
    mover(
      productoId: string,
      cantidad: Prisma.Decimal | number,
      opciones: Opciones,
    ) {
      const cuenta = cuentas.get(productoId);
      const total = new Prisma.Decimal(cantidad);
      if (!cuenta || total.isZero()) return [];
      return total.gt(0)
        ? entrar(productoId, cuenta, total, opciones)
        : salir(productoId, cuenta, total.negated(), opciones);
    },

    // Dice de qué lotes es una parte de lo que está sin lote. El stock no cambia.
    identificar(productoId: string, lotes: CantidadDeLote[]) {
      const cuenta = cuentas.get(productoId);
      if (!cuenta) {
        throw rechazar(
          'SIN_CONTROL_DE_VENCIMIENTO',
          productoId,
          'Este producto no lleva control de vencimiento',
        );
      }
      const total = sumarLotes(lotes);
      exigirLotes(productoId, cuenta, total, lotes);
      if (cuenta.sinLote.lt(total)) {
        throw rechazar(
          'LOTE_INSUFICIENTE',
          productoId,
          `${cuenta.nombre}: sin lote hay ${textoConUnidad(Prisma.Decimal.max(cuenta.sinLote, 0), cuenta.unidadMedida)}`,
        );
      }
      for (const pedido of lotes) {
        sumar(
          elegir(productoId, cuenta, pedido),
          new Prisma.Decimal(pedido.cantidad),
        );
      }
      cuenta.sinLote = cuenta.sinLote.minus(total);
      return { nombre: cuenta.nombre, sinLote: cuenta.sinLote };
    },

    async guardar() {
      if (nuevos.size) {
        await tx.lote.createMany({
          data: [...nuevos].map(({ vencimiento, ...lote }) => ({
            ...lote,
            negocioId,
            sucursalId,
            vencimiento: desdeDia(vencimiento)!,
          })),
        });
      }
      const existentes = [...cambiados].filter((lote) => !nuevos.has(lote));
      if (!existentes.length) return;
      const cantidades = existentes.map(
        ({ id, cantidad }) => Prisma.sql`WHEN ${id} THEN ${cantidad}`,
      );
      await tx.$executeRaw(Prisma.sql`
        UPDATE lotes
        SET cantidad = CASE id ${Prisma.join(cantidades, ' ')} END
        WHERE negocio_id = ${negocioId}
          AND id IN (${Prisma.join(existentes.map((lote) => lote.id))})`);
    },
  };
}

// Lo que se indicó para una entrada: tiene que decir de qué lote es cada unidad.
function exigirLotes(
  productoId: string,
  { nombre, unidadMedida, lotes: actuales }: Cuenta,
  cantidad: Prisma.Decimal,
  lotes: CantidadDeLote[] | null | undefined,
) {
  if (!lotes?.length) {
    throw new BadRequestException({
      statusCode: 400,
      error: 'Bad Request',
      codigo: 'LOTE_REQUERIDO',
      productoId,
      message: `${nombre} lleva control de vencimiento: indicá el lote y la fecha de vencimiento`,
    });
  }
  for (const [i, lote] of lotes.entries()) {
    const error =
      Number(lote.cantidad) > 0
        ? errorDeCantidad(unidadMedida, Number(lote.cantidad))
        : 'La cantidad de cada lote tiene que ser mayor que 0';
    if (error) throw new BadRequestException(`${nombre}: ${error}`);
    if (lotes.slice(0, i).some((l) => clave(l.codigo) === clave(lote.codigo))) {
      throw new BadRequestException(
        `${nombre}: el lote ${lote.codigo} está repetido`,
      );
    }
    // Seguramente es un error al escribirla. Uno sin stock no molesta: así se puede volver
    // a cargar bien uno que se anuló.
    const conOtraFecha = actuales.find(
      (l) =>
        l.cantidad.gt(0) &&
        clave(l.codigo) === clave(lote.codigo) &&
        l.vencimiento !== lote.vencimiento,
    );
    if (conOtraFecha) {
      throw rechazar(
        'LOTE_CON_OTRA_FECHA',
        productoId,
        `${nombre}: el lote ${conOtraFecha.codigo} ya está cargado y vence el ${textoDia(conOtraFecha.vencimiento)}. Revisá la fecha`,
      );
    }
  }
  if (!sumarLotes(lotes).eq(cantidad)) {
    throw new BadRequestException(
      `${nombre}: los lotes suman ${textoCantidad(sumarLotes(lotes))} y entran ${textoConUnidad(cantidad, unidadMedida)}`,
    );
  }
}

// Separa lo que llegó de lo que no, cuando no se sabe de qué lote faltó: se da por
// recibido primero lo que vence antes y, al final, lo que iba sin lote.
export function separarLotes(
  lotes: CantidadDeLote[],
  llego: Prisma.Decimal,
): { llegaron: CantidadDeLote[]; faltan: CantidadDeLote[] } {
  let queda = llego;
  const llegaron: CantidadDeLote[] = [];
  const faltan: CantidadDeLote[] = [];
  for (const lote of lotes) {
    const entra = menor(lote.cantidad, queda);
    const falta = new Prisma.Decimal(lote.cantidad).minus(entra);
    queda = queda.minus(entra);
    if (entra.gt(0)) llegaron.push({ ...lote, cantidad: entra });
    if (falta.gt(0)) faltan.push({ ...lote, cantidad: falta });
  }
  return { llegaron, faltan };
}

// Los que tienen stock, primero el que vence antes. vencido = su fecha ya pasó: ese día
// todavía sirve. db: el de deEmpresa().
export async function buscarLotes(
  db: Pick<Prisma.TransactionClient, 'lote' | 'negocio'>,
  productoIds: string[],
  sucursalIds: string[],
) {
  const lotes = await db.lote.findMany({
    where: {
      productoId: { in: productoIds },
      sucursalId: { in: sucursalIds },
      cantidad: { gt: 0 },
    },
    // Igual que al descontar.
    orderBy: [{ vencimiento: 'asc' }, { creadoEn: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      productoId: true,
      sucursalId: true,
      codigo: true,
      vencimiento: true,
      cantidad: true,
    },
  });
  if (!lotes.length) return [];
  const hoy = await hoyDe(db);
  return lotes.map(({ vencimiento, ...lote }) => {
    const dia = aDia(vencimiento)!;
    return { ...lote, vencimiento: dia, vencido: dia < hoy };
  });
}

// Los de un movimiento, como se muestran en el historial: + entra, - sale.
export const LOTES_DE_MOVIMIENTO = {
  orderBy: [{ lote: { vencimiento: 'asc' } }, { lote: { codigo: 'asc' } }],
  select: {
    cantidad: true,
    lote: { select: { codigo: true, vencimiento: true } },
  },
} satisfies Prisma.MovimientoStock$lotesArgs;

export const aLotes = (
  lotes: {
    cantidad: Prisma.Decimal;
    lote: { codigo: string; vencimiento: Date };
  }[],
) =>
  lotes.map(({ cantidad, lote }) => ({
    codigo: lote.codigo,
    vencimiento: aDia(lote.vencimiento)!,
    cantidad,
  }));
