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
import { coincide, POR_PAGINA } from '../productos/busqueda.js';
import { errorDeCantidad, textoCantidad } from '../productos/unidades.js';
import { conVariante } from '../productos/variantes.js';
import { AccesoSucursalesService } from '../sucursales/acceso-sucursales.service.js';
import type {
  BuscarParaTransferirDto,
  EnviarTransferenciaDto,
  ListarTransferenciasDto,
} from './dto/transferencias.dto.js';
import {
  bloquearStock,
  productoNoDisponible,
  registrarMovimientos,
} from './registrar-movimientos.js';

// Los que se ofrecen al buscar: si no aparece, se escribe algo más.
const MAXIMO_BUSQUEDA = 10;

const DATOS = {
  id: true,
  estado: true,
  enviadaPor: true,
  creadoEn: true,
  cerradaPor: true,
  cerradaEn: true,
  origen: { select: { id: true, nombre: true } },
  destino: { select: { id: true, nombre: true } },
} satisfies Prisma.TransferenciaSelect;

type Sucursal = { id: string; nombre: string };

// Mercadería que va de una sucursal a otra (HU-02-31). Al enviarla sale del origen y
// queda en tránsito, sin estar en ninguna de las dos. Al recibirla entra en el destino
// y, si se cancela, vuelve al origen.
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
    const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
    // Si quedaron menos páginas que la pedida, se muestra la última.
    const pagina = Math.min(pedida ?? 1, paginas);
    const transferencias = await db.transferencia.findMany({
      where,
      orderBy: [{ creadoEn: 'desc' }, { id: 'desc' }],
      skip: (pagina - 1) * POR_PAGINA,
      take: POR_PAGINA,
      select: { ...DATOS, _count: { select: { items: true } } },
    });
    return {
      transferencias: transferencias.map(({ _count, ...datos }) => ({
        ...datos,
        productos: _count.items,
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
          items: {
            orderBy: [
              { producto: { nombre: 'asc' } },
              { producto: { ordenVariante: 'asc' } },
              { productoId: 'asc' },
            ],
            select: {
              cantidad: true,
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

    const { permisos } = await this.permisos.delUsuario(usuarioId);
    const puedeCerrar = (sucursal: Sucursal) =>
      transferencia.estado === 'EN_TRANSITO' &&
      permisos.includes('stock.transferir') &&
      disponibles.some((s) => s.id === sucursal.id && !s.soloConsulta);
    const { items, ...datos } = transferencia;
    return {
      ...datos,
      productos: items.map(
        ({ cantidad, producto: { productoPadreId, ...producto } }) => ({
          ...producto,
          // El que se abre: en una variante, el que la agrupa.
          id: productoPadreId ?? producto.id,
          cantidad,
        }),
      ),
      puedeRecibir: puedeCerrar(datos.destino),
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

  // Los productos activos que se venden, primero los que tienen stock en el origen.
  async productos(
    negocioId: string,
    usuarioId: string,
    { sucursalId, buscar }: BuscarParaTransferirDto,
  ) {
    await this.acceso.exigirParaOperar(usuarioId, [sucursalId]);
    // Por el SKU del producto que las agrupa aparecen todas sus variantes.
    const filtro = buscar
      ? Prisma.sql`AND ((${coincide(buscar, 'v')}) OR (${coincide(buscar, 'p')}))`
      : Prisma.empty;
    return this.prisma.deEmpresa(negocioId).$queryRaw<
      {
        id: string;
        sku: string;
        nombre: string;
        variante: string | null;
        unidadMedida: UnidadMedida;
        cantidad: Prisma.Decimal;
      }[]
    >(Prisma.sql`
      SELECT v.id, v.sku, v.nombre, v.variante, v.unidad_medida AS unidadMedida,
        s.cantidad
      FROM productos v
      JOIN productos p ON p.id = COALESCE(v.producto_padre_id, v.id)
      JOIN stock s ON s.producto_id = v.id AND s.sucursal_id = ${sucursalId}
      WHERE v.negocio_id = ${negocioId} AND v.activo = true ${filtro}
      ORDER BY s.cantidad > 0 DESC, p.nombre, p.id, v.orden_variante, v.id
      LIMIT ${MAXIMO_BUSQUEDA}`);
  }

  // Se envían todos o ninguno. Si no alcanza y la empresa lo permite, devuelve los que
  // quedaron en negativo.
  async enviar(
    negocioId: string,
    actorId: string,
    {
      origenId,
      destinoId,
      observacion,
      productos: pedidos,
    }: EnviarTransferenciaDto,
  ) {
    if (origenId === destinoId) {
      throw new BadRequestException(
        'El destino tiene que ser otra sucursal: elegí una distinta del origen',
      );
    }
    await this.acceso.exigirParaOperar(actorId, [origenId]);

    return this.prisma.deEmpresa(negocioId).$transaction(async (tx) => {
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
      const { enNegativo } = await registrarMovimientos(tx, negocioId, {
        tipo: 'TRANSFERENCIA_SALIDA',
        sucursalId: origenId,
        usuarioId: actorId,
        observacion,
        transferenciaId: id,
        movimientos: pedidos.map(({ productoId, cantidad }) => ({
          productoId,
          cantidad: -cantidad,
        })),
      });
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
        },
      });
      await publicarAviso(tx, negocioId, {
        tipo: 'TRANSFERENCIA',
        sucursalId: destinoId,
        excepto: actorId,
        titulo: `Mercadería en camino a ${destino.nombre}`,
        mensaje: `${origen.nombre} envió ${cuantos(pedidos.length)}. Cuando llegue, confirmá la recepción para sumarla al stock.`,
      });
      return { id, enNegativo };
    });
  }

  // Llegó todo lo que se envió: entra en el destino.
  recibir(negocioId: string, actorId: string, id: string) {
    return this.cerrar(negocioId, actorId, id, 'RECIBIDA');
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
  ) {
    const db = this.prisma.deEmpresa(negocioId);
    const disponibles = await this.acceso.disponibles(actorId);
    // Nada de esto cambia después de enviada.
    const transferencia = await db.transferencia.findFirst({
      where: { id, ...enAlguna(disponibles.map((s) => s.id)) },
      select: {
        origen: { select: { id: true, nombre: true } },
        destino: { select: { id: true, nombre: true } },
        items: { select: { productoId: true, cantidad: true } },
      },
    });
    if (!transferencia) throw new NotFoundException('No encontrado');
    const { origen, destino, items } = transferencia;
    const recibida = estado === 'RECIBIDA';
    // La recibe el destino y la cancela el origen.
    const sucursalId = recibida ? destino.id : origen.id;
    await this.acceso.exigirParaOperar(actorId, [sucursalId]);

    await db.$transaction(async (tx) => {
      // Siempre en este orden, para no trabarse con otra operación: el stock, la
      // sucursal y la transferencia.
      await bloquearStock(
        tx,
        negocioId,
        sucursalId,
        items.map((item) => item.productoId),
      );
      await tx.$queryRaw`
        SELECT id FROM sucursales
        WHERE id = ${sucursalId} AND negocio_id = ${negocioId}
        FOR SHARE`;
      // Si la reciben y la cancelan a la vez, vale la primera.
      const [{ estado: actual }] = await tx.$queryRaw<
        { estado: EstadoTransferencia }[]
      >`SELECT estado FROM transferencias
        WHERE id = ${id} AND negocio_id = ${negocioId}
        FOR UPDATE`;
      if (actual !== 'EN_TRANSITO') throw yaCerrada(actual);

      // Entran también los que se desactivaron en el camino: si no, se perderían.
      await registrarMovimientos(tx, negocioId, {
        tipo: recibida ? 'TRANSFERENCIA_ENTRADA' : 'TRANSFERENCIA_CANCELADA',
        sucursalId,
        usuarioId: actorId,
        transferenciaId: id,
        movimientos: items,
      });
      await tx.transferencia.update({
        where: { id },
        data: {
          estado,
          cerradaPorId: actorId,
          cerradaPor: await autorDe(tx, negocioId, actorId),
          cerradaEn: new Date(),
        },
      });
      await registrarActividad(tx, negocioId, {
        accion: recibida ? 'transferencia.recibir' : 'transferencia.cancelar',
        usuarioId: actorId,
        entidadId: id,
        entidad: recorrido(origen, destino),
      });
      // A la otra sucursal, que es la que no se enteró.
      await publicarAviso(tx, negocioId, {
        tipo: 'TRANSFERENCIA',
        sucursalId: recibida ? origen.id : destino.id,
        excepto: actorId,
        titulo: recibida
          ? `${destino.nombre} recibió la mercadería`
          : `Se canceló un envío a ${destino.nombre}`,
        mensaje: recibida
          ? `Llegó lo que envió ${origen.nombre}: ${cuantos(items.length)}.`
          : `${origen.nombre} canceló el envío de ${cuantos(items.length)}. El stock volvió a ${origen.nombre}.`,
      });
    });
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

const enAlguna = (sucursalIds: string[]) =>
  ({
    OR: [{ origenId: { in: sucursalIds } }, { destinoId: { in: sucursalIds } }],
  }) satisfies Prisma.TransferenciaWhereInput;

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
