import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  autorDe,
  registrarActividad,
} from '../auditoria/registrar-actividad.js';
import { publicarAviso } from '../avisos/publicar-aviso.js';
import {
  type EstadoTransferencia,
  Prisma,
  type UnidadMedida,
} from '../generated/prisma/client.js';
import { PermisosService } from '../permisos/permisos.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { POR_PAGINA } from '../productos/busqueda.js';
import {
  errorDeCantidad,
  textoCantidad,
  textoConUnidad,
} from '../productos/unidades.js';
import { conVariante } from '../productos/variantes.js';
import { AccesoSucursalesService } from '../sucursales/acceso-sucursales.service.js';
import type {
  EnviarTransferenciaDto,
  ListarTransferenciasDto,
  RecibirTransferenciaDto,
} from './dto/transferencias.dto.js';
import { recortar } from './alertas.js';
import { MOTIVOS } from './historial-stock.service.js';
import {
  aLotes,
  type CantidadDeLote,
  LOTES_DE_MOVIMIENTO,
  separarLotes,
} from './lotes.js';
import { aDia, desdeDia, estaAtrasada, hoyDe } from './por-llegar.js';
import {
  bloquearStock,
  productoNoDisponible,
  registrarMovimientos,
} from './registrar-movimientos.js';

const DATOS = {
  id: true,
  estado: true,
  enviadaPor: true,
  creadoEn: true,
  fechaEstimada: true,
  cerradaPor: true,
  cerradaEn: true,
  origen: { select: { id: true, nombre: true } },
  destino: { select: { id: true, nombre: true } },
} satisfies Prisma.TransferenciaSelect;

type Sucursal = { id: string; nombre: string };

// Mercadería que va de una sucursal a otra (HU-02-31). Al enviarla sale del origen y
// queda en tránsito, sin estar en ninguna de las dos. Al recibirla entra en el destino
// y, si se cancela, vuelve al origen. Si llegó menos (HU-02-32), entra lo que llegó y la
// diferencia queda como merma del origen o vuelve a su stock.
@Injectable()
export class TransferenciasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly acceso: AccesoSucursalesService,
    private readonly permisos: PermisosService,
  ) {}

  // Primero las últimas.
  async listar(
    negocioId: string,
    usuarioId: string,
    { estado, pagina: pedida }: ListarTransferenciasDto,
  ) {
    const db = this.prisma.deEmpresa(negocioId);
    const sucursales = await this.acceso.paraConsultar(usuarioId);
    const suyas = enAlguna(sucursales);
    const where = { ...suyas, ...(estado && { estado }) };
    const total = await db.transferencia.count({ where });
    const hoy = await hoyDe(db);
    const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
    // Si quedaron menos páginas que la pedida, se muestra la última.
    const pagina = Math.min(pedida ?? 1, paginas);
    const transferencias = await db.transferencia.findMany({
      where,
      orderBy: [{ creadoEn: 'desc' }, { id: 'desc' }],
      skip: (pagina - 1) * POR_PAGINA,
      take: POR_PAGINA,
      select: {
        ...DATOS,
        _count: { select: { items: true } },
        // Alcanza con una para saber que llegó con diferencias.
        items: {
          where: { motivoDiferencia: { not: null } },
          select: { productoId: true },
          take: 1,
        },
      },
    });
    return {
      transferencias: transferencias.map(({ _count, items, ...datos }) => ({
        ...datos,
        ...llegada(datos, hoy),
        productos: _count.items,
        conDiferencias: items.length > 0,
      })),
      total,
      pagina,
      paginas,
    };
  }

  // Con qué puede hacer quien la mira: recibirla, si trabaja en el destino, o
  // cancelarla, si trabaja en el origen.
  async ver(negocioId: string, usuarioId: string, id: string) {
    const disponibles = await this.acceso.disponibles(usuarioId);
    const transferencia = await this.prisma
      .deEmpresa(negocioId)
      .transferencia.findFirst({
        where: { id, ...enAlguna(disponibles.map((s) => s.id)) },
        select: {
          ...DATOS,
          observacion: true,
          observacionRecepcion: true,
          items: {
            orderBy: [
              { producto: { nombre: 'asc' } },
              { producto: { ordenVariante: 'asc' } },
              { productoId: 'asc' },
            ],
            select: {
              cantidad: true,
              recibida: true,
              motivoDiferencia: true,
              destinoDiferencia: true,
              producto: {
                select: {
                  id: true,
                  productoPadreId: true,
                  nombre: true,
                  variante: true,
                  sku: true,
                  unidadMedida: true,
                },
              },
            },
          },
        },
      });
    if (!transferencia) throw new NotFoundException('No encontrado');

    const { soloConsulta } = await this.prisma
      .deEmpresa(negocioId)
      .sucursal.findFirstOrThrow({
        where: { id: transferencia.origen.id },
        select: { soloConsulta: true },
      });
    const lotes = await lotesEnviados(this.prisma.deEmpresa(negocioId), id);
    const { permisos } = await this.permisos.delUsuario(usuarioId);
    const puedeCerrar = (sucursal: Sucursal) =>
      transferencia.estado === 'EN_TRANSITO' &&
      permisos.includes('stock.transferir') &&
      disponibles.some((s) => s.id === sucursal.id && !s.soloConsulta);
    const { items, ...datos } = transferencia;
    return {
      ...datos,
      ...llegada(datos, await hoyDe(this.prisma.deEmpresa(negocioId))),
      productos: items.map(
        ({ producto: { productoPadreId, ...producto }, ...cantidades }) => ({
          ...producto,
          // El que se abre: en una variante, el que la agrupa.
          id: productoPadreId ?? producto.id,
          // El que se envió, para indicar cuánto llegó.
          productoId: producto.id,
          // De qué lotes salió (HU-02-39). Vacío = no lleva control de vencimiento.
          lotes: lotes.get(producto.id) ?? [],
          ...cantidades,
        }),
      ),
      puedeRecibir: puedeCerrar(datos.destino),
      // false = lo que no llegó no puede volver al origen: quedó en solo consulta.
      puedeVolver: !soloConsulta,
      puedeCancelar: puedeCerrar(datos.origen),
    };
  }

  // Todas las que operan, también las que no tiene asignadas: ahí no ve el stock, solo
  // les envía.
  destinos(negocioId: string) {
    return this.prisma.deEmpresa(negocioId).sucursal.findMany({
      where: { activa: true, soloConsulta: false },
      orderBy: [{ esPrincipal: 'desc' }, { nombre: 'asc' }],
      select: { id: true, nombre: true },
    });
  }

  // Se envían todos o ninguno. Si no alcanza y la empresa lo permite, devuelve los que
  // quedaron en negativo y los que ya no alcanzan para lo reservado (HU-02-42).
  async enviar(
    negocioId: string,
    actorId: string,
    {
      origenId,
      destinoId,
      observacion,
      fechaEstimada = null,
      productos: pedidos,
    }: EnviarTransferenciaDto,
  ) {
    if (origenId === destinoId) {
      throw new BadRequestException(
        'El destino tiene que ser otra sucursal: elegí una distinta del origen',
      );
    }
    await this.acceso.exigirParaOperar(actorId, [origenId]);
    const db = this.prisma.deEmpresa(negocioId);
    if (fechaEstimada) exigirDesdeHoy(fechaEstimada, await hoyDe(db));

    return db.$transaction(async (tx) => {
      const ids = pedidos.map((p) => p.productoId);
      await bloquearStock(tx, negocioId, origenId, ids);
      const { origen, destino } = await this.bloquearSucursales(
        tx,
        negocioId,
        origenId,
        destinoId,
      );
      const productos = await tx.producto.findMany({
        where: { id: { in: ids }, activo: true },
        select: { id: true, nombre: true, variante: true, unidadMedida: true },
      });
      if (productos.length !== ids.length) throw productoNoDisponible();
      const porId = new Map(productos.map((p) => [p.id, p]));
      for (const { productoId, cantidad } of pedidos) {
        const producto = porId.get(productoId)!;
        const error = errorDeCantidad(producto.unidadMedida, cantidad);
        if (error) {
          throw new BadRequestException(`${conVariante(producto)}: ${error}`);
        }
      }

      const { id } = await tx.transferencia.create({
        data: {
          negocioId,
          origenId,
          destinoId,
          observacion,
          fechaEstimada: desdeDia(fechaEstimada),
          enviadaPorId: actorId,
          enviadaPor: await autorDe(tx, negocioId, actorId),
        },
        select: { id: true },
      });
      await tx.transferenciaItem.createMany({
        data: pedidos.map(({ productoId, cantidad }) => ({
          transferenciaId: id,
          productoId,
          negocioId,
          cantidad,
        })),
      });
      const { enNegativo, sinReserva } = await registrarMovimientos(
        tx,
        negocioId,
        {
          tipo: 'TRANSFERENCIA_SALIDA',
          sucursalId: origenId,
          usuarioId: actorId,
          observacion,
          transferenciaId: id,
          respetarReservas: true,
          movimientos: pedidos.map(({ productoId, cantidad, loteId }) => ({
            productoId,
            cantidad: -cantidad,
            loteId,
          })),
        },
      );
      await registrarActividad(tx, negocioId, {
        accion: 'transferencia.enviar',
        usuarioId: actorId,
        entidadId: id,
        entidad: recorrido(origen, destino),
        despues: {
          origen: origen.nombre,
          destino: destino.nombre,
          productos: pedidos.map(
            ({ productoId, cantidad }) =>
              `${conVariante(porId.get(productoId)!)}: ${textoCantidad(cantidad)}`,
          ),
          observacion,
          fechaEstimada,
        },
      });
      await publicarAviso(tx, negocioId, {
        tipo: 'TRANSFERENCIA',
        sucursalId: destinoId,
        excepto: actorId,
        titulo: `Mercadería en camino a ${destino.nombre}`,
        mensaje: `${origen.nombre} envió ${cuantos(pedidos.length)}.${fechaEstimada ? ` Llegada estimada: ${fechaEstimada.split('-').reverse().join('/')}.` : ''} Cuando llegue, confirmá la recepción para sumarla al stock.`,
      });
      return { id, enNegativo, sinReserva };
    });
  }

  // Mientras está en camino, la cambia quien trabaja en cualquiera de las dos (HU-02-41).
  async cambiarFecha(
    negocioId: string,
    actorId: string,
    id: string,
    fechaEstimada: string | null,
  ) {
    const db = this.prisma.deEmpresa(negocioId);
    const disponibles = await this.acceso.disponibles(actorId);
    const transferencia = await db.transferencia.findFirst({
      where: { id, ...enAlguna(disponibles.map((s) => s.id)) },
      select: {
        origen: { select: { id: true, nombre: true } },
        destino: { select: { id: true, nombre: true } },
      },
    });
    if (!transferencia) throw new NotFoundException('No encontrado');
    const { origen, destino } = transferencia;
    const suyas = disponibles.filter((s) =>
      [origen.id, destino.id].includes(s.id),
    );
    // Alcanza con poder operar en una.
    const { id: desde } = suyas.find((s) => !s.soloConsulta) ?? suyas[0];
    await this.acceso.exigirParaOperar(actorId, [desde]);
    if (fechaEstimada) exigirDesdeHoy(fechaEstimada, await hoyDe(db));

    await db.$transaction(async (tx) => {
      const [{ estado }] = await tx.$queryRaw<
        { estado: EstadoTransferencia }[]
      >`SELECT estado FROM transferencias
        WHERE id = ${id} AND negocio_id = ${negocioId}
        FOR UPDATE`;
      if (estado !== 'EN_TRANSITO') throw yaCerrada(estado);
      const antes = await tx.transferencia.findUniqueOrThrow({
        where: { id },
        select: { fechaEstimada: true },
      });
      await tx.transferencia.update({
        where: { id },
        data: { fechaEstimada: desdeDia(fechaEstimada) },
      });
      await registrarActividad(tx, negocioId, {
        accion: 'transferencia.cambiar_fecha',
        usuarioId: actorId,
        entidadId: id,
        entidad: recorrido(origen, destino),
        antes: { fechaEstimada: aDia(antes.fechaEstimada) },
        despues: { fechaEstimada },
      });
    });
  }

  // Entra en el destino lo que llegó. Sin diferencias, todo lo que se envió.
  recibir(
    negocioId: string,
    actorId: string,
    id: string,
    recepcion: RecibirTransferenciaDto,
  ) {
    return this.cerrar(negocioId, actorId, id, 'RECIBIDA', recepcion);
  }

  // No llegó a recibirse: vuelve al origen.
  cancelar(negocioId: string, actorId: string, id: string) {
    return this.cerrar(negocioId, actorId, id, 'CANCELADA');
  }

  private async cerrar(
    negocioId: string,
    actorId: string,
    id: string,
    estado: Exclude<EstadoTransferencia, 'EN_TRANSITO'>,
    { diferencias: pedidas, observacion }: RecibirTransferenciaDto = {},
  ) {
    const db = this.prisma.deEmpresa(negocioId);
    const disponibles = await this.acceso.disponibles(actorId);
    // Nada de esto cambia después de enviada.
    const transferencia = await db.transferencia.findFirst({
      where: { id, ...enAlguna(disponibles.map((s) => s.id)) },
      select: {
        origen: { select: { id: true, nombre: true } },
        destino: { select: { id: true, nombre: true } },
        items: {
          select: {
            productoId: true,
            cantidad: true,
            producto: {
              select: { nombre: true, variante: true, unidadMedida: true },
            },
          },
        },
      },
    });
    if (!transferencia) throw new NotFoundException('No encontrado');
    const { origen, destino, items } = transferencia;
    const recibida = estado === 'RECIBIDA';
    // La recibe el destino y la cancela el origen.
    const sucursalId = recibida ? destino.id : origen.id;
    await this.acceso.exigirParaOperar(actorId, [sucursalId]);
    const diferencias = revisarDiferencias(items, pedidas ?? []);
    const llego = new Map(diferencias.map((d) => [d.productoId, d.recibida]));

    await db.$transaction(async (tx) => {
      // Siempre en este orden, para no trabarse con otra operación: el stock, las
      // sucursales y la transferencia.
      const sucursalIds = diferencias.length
        ? [origen.id, destino.id]
        : [sucursalId];
      await tx.$queryRaw(Prisma.sql`
        SELECT producto_id FROM stock
        WHERE negocio_id = ${negocioId}
          AND producto_id IN (${Prisma.join(items.map((item) => item.productoId))})
          AND sucursal_id IN (${Prisma.join(sucursalIds)})
        ORDER BY producto_id, sucursal_id
        FOR UPDATE`);
      const sucursales = await tx.$queryRaw<
        { id: string; soloConsulta: number }[]
      >(Prisma.sql`
        SELECT id, solo_consulta AS soloConsulta FROM sucursales
        WHERE id IN (${Prisma.join(sucursalIds)}) AND negocio_id = ${negocioId}
        ORDER BY id
        FOR SHARE`);
      // Si la reciben y la cancelan a la vez, vale la primera.
      const [{ estado: actual }] = await tx.$queryRaw<
        { estado: EstadoTransferencia }[]
      >`SELECT estado FROM transferencias
        WHERE id = ${id} AND negocio_id = ${negocioId}
        FOR UPDATE`;
      if (actual !== 'EN_TRANSITO') throw yaCerrada(actual);
      // Ahí el stock quedaría trabado: esa sucursal ya no opera.
      if (
        diferencias.some((d) => d.destino === 'ORIGEN') &&
        sucursales.some((s) => s.id === origen.id && s.soloConsulta)
      ) {
        throw new ConflictException(
          `${origen.nombre} quedó en solo consulta y no puede recibir lo que no llegó: registralo como merma`,
        );
      }

      // Entra en los mismos lotes con los que salió.
      const lotes = await lotesEnviados(tx, id);
      const lotesDe = (productoId: string) =>
        separarLotes(
          lotes.get(productoId) ?? [],
          llego.get(productoId) ?? new Prisma.Decimal(Infinity),
        );

      // Entran también los que se desactivaron en el camino: si no, se perderían.
      await registrarMovimientos(tx, negocioId, {
        tipo: recibida ? 'TRANSFERENCIA_ENTRADA' : 'TRANSFERENCIA_CANCELADA',
        sucursalId,
        usuarioId: actorId,
        transferenciaId: id,
        permitirSinLote: true,
        movimientos: items
          .map(({ productoId, cantidad }) => ({
            productoId,
            cantidad: llego.get(productoId) ?? cantidad,
            lotes: lotesDe(productoId).llegaron,
          }))
          .filter(({ cantidad }) => !cantidad.isZero()),
      });
      if (diferencias.length) {
        await this.registrarDiferencias(tx, negocioId, {
          id,
          actorId,
          origenId: origen.id,
          observacion,
          diferencias: diferencias.map((d) => ({
            ...d,
            lotes: lotesDe(d.productoId).faltan,
          })),
        });
      }
      if (recibida) {
        await tx.$executeRaw`
          UPDATE transferencia_items SET recibida = cantidad
          WHERE transferencia_id = ${id} AND negocio_id = ${negocioId}
            AND recibida IS NULL`;
      }
      await tx.transferencia.update({
        where: { id },
        data: {
          estado,
          cerradaPorId: actorId,
          cerradaPor: await autorDe(tx, negocioId, actorId),
          cerradaEn: new Date(),
          observacionRecepcion: observacion,
        },
      });
      await registrarActividad(tx, negocioId, {
        accion: recibida ? 'transferencia.recibir' : 'transferencia.cancelar',
        usuarioId: actorId,
        entidadId: id,
        entidad: recorrido(origen, destino),
        despues: {
          diferencias: diferencias.map(
            (d) =>
              `${d.nombre}: ${textoDiferencia(d)} (${MOTIVOS[d.motivo].toLowerCase()}, ${d.destino === 'MERMA' ? 'merma' : 'vuelve al origen'})`,
          ),
          observacion,
        },
      });
      // A la otra sucursal, que es la que no se enteró.
      await publicarAviso(tx, negocioId, {
        tipo: 'TRANSFERENCIA',
        sucursalId: recibida ? origen.id : destino.id,
        excepto: actorId,
        ...(diferencias.length
          ? avisoDeDiferencias(origen, destino, diferencias)
          : {
              titulo: recibida
                ? `${destino.nombre} recibió la mercadería`
                : `Se canceló un envío a ${destino.nombre}`,
              mensaje: recibida
                ? `Llegó lo que envió ${origen.nombre}: ${cuantos(items.length)}.`
                : `${origen.nombre} canceló el envío de ${cuantos(items.length)}. El stock volvió a ${origen.nombre}.`,
            }),
      });
    });
  }

  // Lo que no llegó vuelve al origen y, si se dio por perdido, sale enseguida como merma,
  // con el costo de ese momento. Van juntos: así la merma no cambia lo que hay en el
  // origen, ni abre o resuelve sus alertas.
  private async registrarDiferencias(
    tx: Prisma.TransactionClient,
    negocioId: string,
    {
      id,
      actorId,
      origenId,
      observacion,
      diferencias,
    }: {
      id: string;
      actorId: string;
      origenId: string;
      observacion?: string | null;
      diferencias: (Diferencia & { lotes: CantidadDeLote[] })[];
    },
  ) {
    const costos = new Map(
      (
        await tx.producto.findMany({
          where: { id: { in: diferencias.map((d) => d.productoId) } },
          select: { id: true, precioCosto: true },
        })
      ).map((p) => [p.id, p.precioCosto]),
    );
    await registrarMovimientos(tx, negocioId, {
      tipo: 'TRANSFERENCIA_DIFERENCIA',
      sucursalId: origenId,
      usuarioId: actorId,
      observacion,
      transferenciaId: id,
      permitirSinLote: true,
      movimientos: diferencias.flatMap(
        ({ productoId, falta, motivo, destino, lotes }) => [
          { productoId, cantidad: falta, motivo, lotes },
          ...(destino === 'MERMA'
            ? [
                {
                  productoId,
                  cantidad: falta.negated(),
                  motivo,
                  lotes,
                  tipo: 'MERMA' as const,
                  costoUnitario: costos.get(productoId),
                },
              ]
            : []),
        ],
      ),
    });
    for (const { productoId, recibida, motivo, destino } of diferencias) {
      await tx.transferenciaItem.update({
        where: {
          transferenciaId_productoId: { transferenciaId: id, productoId },
        },
        data: {
          recibida,
          motivoDiferencia: motivo,
          destinoDiferencia: destino,
        },
      });
    }
  }

  // Mientras se envía, ninguna de las dos se puede desactivar. FOR SHARE: lee lo último
  // guardado, no lo que había al empezar la transacción.
  private async bloquearSucursales(
    tx: Prisma.TransactionClient,
    negocioId: string,
    origenId: string,
    destinoId: string,
  ) {
    const filas = await tx.$queryRaw<Sucursal[]>`
      SELECT id, nombre FROM sucursales
      WHERE negocio_id = ${negocioId} AND id IN (${origenId}, ${destinoId})
        AND activa = true AND solo_consulta = false
      ORDER BY id
      FOR SHARE`;
    const origen = filas.find((s) => s.id === origenId);
    const destino = filas.find((s) => s.id === destinoId);
    if (!origen || !destino) {
      throw new ConflictException(
        `La sucursal de ${origen ? 'destino' : 'origen'} no está disponible: elegí otra`,
      );
    }
    return { origen, destino };
  }
}

// Los lotes con los que salió cada producto (HU-02-39), primero lo que vence antes. Lo que
// iba sin lote no está.
async function lotesEnviados(
  db: Pick<Prisma.TransactionClient, 'movimientoStock'>,
  transferenciaId: string,
): Promise<Map<string, CantidadDeLote[]>> {
  const movimientos = await db.movimientoStock.findMany({
    where: { transferenciaId, tipo: 'TRANSFERENCIA_SALIDA' },
    select: { productoId: true, lotes: LOTES_DE_MOVIMIENTO },
  });
  return new Map(
    movimientos.map(({ productoId, lotes }) => [
      productoId,
      aLotes(lotes).map((lote) => ({ ...lote, cantidad: lote.cantidad.abs() })),
    ]),
  );
}

const enAlguna = (sucursalIds: string[]) =>
  ({
    OR: [{ origenId: { in: sucursalIds } }, { destinoId: { in: sucursalIds } }],
  }) satisfies Prisma.TransferenciaWhereInput;

// Solo se atrasa lo que sigue en camino.
function llegada(
  {
    estado,
    fechaEstimada,
  }: { estado: EstadoTransferencia; fechaEstimada: Date | null },
  hoy: string,
) {
  const dia = aDia(fechaEstimada);
  return {
    fechaEstimada: dia,
    atrasada: estado === 'EN_TRANSITO' && estaAtrasada(dia, hoy),
  };
}

function exigirDesdeHoy(fecha: string, hoy: string) {
  if (fecha < hoy) {
    throw new BadRequestException(
      'La fecha estimada no puede ser anterior a hoy',
    );
  }
}

// Lo que se indicó al recibirla, con lo que falta de cada uno. No puede llegar más de lo
// que se envió.
function revisarDiferencias(
  items: {
    productoId: string;
    cantidad: Prisma.Decimal;
    producto: {
      nombre: string;
      variante: string | null;
      unidadMedida: UnidadMedida;
    };
  }[],
  pedidas: NonNullable<RecibirTransferenciaDto['diferencias']>,
) {
  return pedidas.map(({ productoId, recibida, motivo, destino }) => {
    const item = items.find((i) => i.productoId === productoId);
    if (!item) {
      throw new BadRequestException(
        'Alguno de los productos no es de esta transferencia',
      );
    }
    const { unidadMedida } = item.producto;
    const nombre = conVariante(item.producto);
    const error = errorDeCantidad(unidadMedida, recibida);
    if (error) throw new BadRequestException(`${nombre}: ${error}`);
    const falta = item.cantidad.minus(recibida);
    if (falta.lt(0)) {
      throw new BadRequestException(
        `${nombre}: no se puede recibir más de lo que se envió (${textoConUnidad(item.cantidad, unidadMedida)})`,
      );
    }
    if (falta.isZero()) {
      throw new BadRequestException(
        `${nombre}: llegó todo lo que se envió, no hay diferencia`,
      );
    }
    return {
      productoId,
      nombre,
      unidadMedida,
      enviada: item.cantidad,
      recibida: new Prisma.Decimal(recibida),
      falta,
      motivo,
      destino,
    };
  });
}

type Diferencia = ReturnType<typeof revisarDiferencias>[number];

// "llegaron 3 de 4 unidades".
const textoDiferencia = ({ recibida, enviada, unidadMedida }: Diferencia) =>
  `${recibida.eq(1) ? 'llegó' : 'llegaron'} ${textoCantidad(recibida)} de ${textoConUnidad(enviada, unidadMedida)}`;

function avisoDeDiferencias(
  origen: Sucursal,
  destino: Sucursal,
  diferencias: Diferencia[],
) {
  const [una] = diferencias;
  const quePaso =
    una.destino === 'MERMA'
      ? 'Lo que falta se registró como merma'
      : `Lo que falta volvió al stock de ${origen.nombre}`;
  return {
    titulo: `${destino.nombre} recibió menos de lo enviado`,
    mensaje:
      diferencias.length === 1
        ? `${recortar(una.nombre)}: ${textoDiferencia(una)}. Motivo: ${MOTIVOS[una.motivo].toLowerCase()}. ${quePaso}.`
        : `De ${diferencias.length} productos llegó menos de lo que envió ${origen.nombre}. En la transferencia está cuánto faltó de cada uno y por qué.`,
  };
}

const recorrido = (origen: Sucursal, destino: Sucursal) =>
  `${origen.nombre} → ${destino.nombre}`;

const cuantos = (productos: number) =>
  productos === 1 ? '1 producto' : `${productos} productos`;

const yaCerrada = (estado: EstadoTransferencia) =>
  new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    codigo: 'TRANSFERENCIA_CERRADA',
    message:
      estado === 'RECIBIDA'
        ? 'Esta transferencia ya se recibió'
        : 'Esta transferencia se canceló',
  });
