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
import { Prisma, type UnidadMedida } from '../generated/prisma/client.js';
import { diasEntre, sumarDias } from '../planes/vencimiento.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { coincide, enCategoria, POR_PAGINA } from '../productos/busqueda.js';
import {
  errorDeCantidad,
  textoCantidad,
  textoConUnidad,
} from '../productos/unidades.js';
import { conVariante } from '../productos/variantes.js';
import { AccesoSucursalesService } from '../sucursales/acceso-sucursales.service.js';
import type {
  EstadoReserva,
  ListarReservasDto,
  ReservarDto,
} from './dto/reservas.dto.js';
import { textoDia } from './lotes.js';
import { aDia, desdeDia, hoyDe } from './por-llegar.js';
import {
  bloquearStock,
  productoNoDisponible,
} from './registrar-movimientos.js';
import { estaVigente, reservadoEn } from './reservas.js';

// Lo máximo que puede durar una reserva: evita que un año mal escrito deje la mercadería
// apartada para siempre.
const DIAS_MAXIMO = 365;

type Fila = {
  id: string;
  cantidad: Prisma.Decimal;
  referencia: string;
  vencimiento: string;
  creadaPor: string;
  creadoEn: Date;
  canceladaPor: string | null;
  canceladaEn: Date | null;
  // El que se abre: en una variante, el que la agrupa.
  abreId: string;
  nombre: string;
  variante: string | null;
  sku: string;
  unidadMedida: UnidadMedida;
  sucursalId: string;
  sucursal: string;
  // Llega como 0 o 1.
  alcanza: number;
};

// Reserva de stock para un cliente (HU-02-42): aparta unidades sin moverlas. Al cancelarla
// o al vencer, vuelven a estar disponibles.
@Injectable()
export class ReservasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly acceso: AccesoSucursalesService,
  ) {}

  // Las vigentes, primero las que vencen antes; las demás, primero las últimas. También las
  // de productos que se desactivaron: siguen apartando stock.
  async listar(
    negocioId: string,
    usuarioId: string,
    { buscar, categoria, estado, pagina: pedida }: ListarReservasDto,
  ) {
    const db = this.prisma.deEmpresa(negocioId);
    const sucursales = await this.acceso.paraConsultar(usuarioId);
    const hoy = await hoyDe(db);
    const enSucursales = Prisma.sql`r.negocio_id = ${negocioId}
      AND r.sucursal_id IN (${Prisma.join(
        // '' = en ninguna: todavía no le asignaron sucursales.
        sucursales.length ? sucursales : [''],
      )})`;
    const deEstado: Record<EstadoReserva, Prisma.Sql> = {
      VIGENTE: estaVigente(hoy),
      VENCIDA: Prisma.sql`r.cancelada_en IS NULL AND r.vencimiento < ${hoy}`,
      CANCELADA: Prisma.sql`r.cancelada_en IS NOT NULL`,
    };
    const elegido = estado ?? 'VIGENTE';
    const donde = [enSucursales, deEstado[elegido]];
    if (categoria) donde.push(enCategoria(negocioId, categoria));
    if (buscar) {
      const patron = `%${buscar.replace(/[!%_]/g, '!$&')}%`;
      donde.push(
        Prisma.sql`((${coincide(buscar, 'v')}) OR (${coincide(buscar, 'p')})
          OR r.referencia LIKE ${patron} ESCAPE '!')`,
      );
    }
    const desde = Prisma.sql`
      FROM reservas r
      JOIN productos v ON v.id = r.producto_id
      JOIN productos p ON p.id = COALESCE(v.producto_padre_id, v.id)
      JOIN sucursales u ON u.id = r.sucursal_id
      JOIN stock s
        ON s.producto_id = r.producto_id AND s.sucursal_id = r.sucursal_id
      WHERE ${Prisma.join(donde, ' AND ')}`;
    const [{ cuantas }] = await db.$queryRaw<{ cuantas: bigint }[]>(
      Prisma.sql`SELECT COUNT(*) AS cuantas ${desde}`,
    );
    const total = Number(cuantas);
    const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
    // Si quedaron menos páginas que la pedida, se muestra la última.
    const pagina = Math.min(pedida ?? 1, paginas);
    const orden = {
      VIGENTE: Prisma.sql`r.vencimiento, r.creado_en`,
      VENCIDA: Prisma.sql`r.vencimiento DESC, r.creado_en DESC`,
      CANCELADA: Prisma.sql`r.cancelada_en DESC`,
    }[elegido];
    const filas = total
      ? await db.$queryRaw<Fila[]>(Prisma.sql`
          SELECT r.id, r.cantidad, r.referencia,
            DATE_FORMAT(r.vencimiento, '%Y-%m-%d') AS vencimiento,
            r.creada_por AS creadaPor, r.creado_en AS creadoEn,
            r.cancelada_por AS canceladaPor, r.cancelada_en AS canceladaEn,
            p.id AS abreId, v.nombre, v.variante, v.sku,
            v.unidad_medida AS unidadMedida,
            u.id AS sucursalId, u.nombre AS sucursal,
            s.cantidad >= (
              SELECT COALESCE(SUM(o.cantidad), 0) FROM reservas o
              WHERE o.producto_id = r.producto_id
                AND o.sucursal_id = r.sucursal_id
                AND o.cancelada_en IS NULL AND o.vencimiento >= ${hoy}
            ) AS alcanza
          ${desde}
          ORDER BY ${orden}, r.id
          LIMIT ${POR_PAGINA} OFFSET ${(pagina - 1) * POR_PAGINA}`)
      : [];
    return {
      reservas: filas.map(
        ({
          abreId,
          nombre,
          variante,
          sku,
          unidadMedida,
          alcanza,
          ...reserva
        }) => ({
          ...reserva,
          estado: elegido,
          // Los que faltan; negativo = ya venció.
          dias: diasEntre(hoy, reserva.vencimiento),
          // false = se perdió mercadería y ya no hay para todo lo reservado.
          alcanza: elegido !== 'VIGENTE' || !!alcanza,
          producto: { id: abreId, nombre, variante, sku, unidadMedida },
        }),
      ),
      total,
      // Para distinguir "no hay con estos filtros" de "todavía no hay ninguna".
      hayReservas:
        total > 0 ||
        (await db.reserva.count({
          where: { sucursalId: { in: sucursales } },
        })) > 0,
      pagina,
      paginas,
    };
  }

  // Nunca más de lo disponible, aunque la empresa permita el stock negativo: no se puede
  // comprometer lo que no hay.
  async reservar(
    negocioId: string,
    actorId: string,
    { productoId, sucursalId, cantidad, referencia, vencimiento }: ReservarDto,
  ) {
    const [sucursal] = await this.acceso.exigirParaOperar(actorId, [
      sucursalId,
    ]);
    const db = this.prisma.deEmpresa(negocioId);
    const hoy = await hoyDe(db);
    if (vencimiento < hoy) {
      throw new BadRequestException(
        'El vencimiento no puede ser anterior a hoy',
      );
    }
    if (vencimiento > sumarDias(hoy, DIAS_MAXIMO)) {
      throw new BadRequestException('Se puede reservar hasta por un año');
    }

    return db.$transaction(async (tx) => {
      // Si dos personas reservan a la vez, la segunda espera y ve lo que dejó la primera.
      const stock = await bloquearStock(tx, negocioId, sucursalId, [
        productoId,
      ]);
      const producto = await tx.producto.findFirst({
        where: { id: productoId, activo: true },
        select: { nombre: true, variante: true, unidadMedida: true },
      });
      if (!producto) throw productoNoDisponible();
      const error = errorDeCantidad(producto.unidadMedida, cantidad);
      if (error) throw new BadRequestException(error);

      const habia = stock.get(productoId)!;
      const reservado = (
        await reservadoEn(tx, negocioId, [productoId], sucursalId, hoy)
      )(productoId);
      const disponible = habia.minus(reservado);
      if (disponible.lt(cantidad)) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          codigo: 'DISPONIBLE_INSUFICIENTE',
          stock: habia,
          reservado,
          disponible,
          message: disponible.gt(0)
            ? `No se puede reservar más de lo disponible en ${sucursal.nombre}: ${textoConUnidad(disponible, producto.unidadMedida)}`
            : `No queda nada disponible en ${sucursal.nombre} para reservar`,
        });
      }

      const { id } = await tx.reserva.create({
        data: {
          negocioId,
          productoId,
          sucursalId,
          cantidad,
          referencia,
          vencimiento: desdeDia(vencimiento)!,
          creadaPorId: actorId,
          creadaPor: await autorDe(tx, negocioId, actorId),
        },
        select: { id: true },
      });
      await registrarActividad(tx, negocioId, {
        accion: 'reserva.crear',
        usuarioId: actorId,
        entidadId: id,
        entidad: conVariante(producto).slice(0, 255),
        despues: {
          cantidadReservada: textoCantidad(cantidad),
          referencia,
          reservadoHasta: textoDia(vencimiento),
          sucursales: [sucursal.nombre],
        },
      });
      return { id, disponible: disponible.minus(cantidad) };
    });
  }

  async cancelar(negocioId: string, actorId: string, id: string) {
    const db = this.prisma.deEmpresa(negocioId);
    const disponibles = await this.acceso.disponibles(actorId);
    const reserva = await db.reserva.findFirst({
      where: { id, sucursalId: { in: disponibles.map((s) => s.id) } },
      select: {
        sucursalId: true,
        cantidad: true,
        referencia: true,
        vencimiento: true,
        producto: { select: { nombre: true, variante: true } },
        sucursal: { select: { nombre: true } },
      },
    });
    if (!reserva) throw new NotFoundException('No encontrado');
    await this.acceso.exigirParaOperar(actorId, [reserva.sucursalId]);
    const hoy = await hoyDe(db);
    if (aDia(reserva.vencimiento)! < hoy) throw yaCerrada('VENCIDA');

    await db.$transaction(async (tx) => {
      // Si la cancelan dos personas a la vez, vale la primera.
      const { count } = await tx.reserva.updateMany({
        where: { id, canceladaEn: null },
        data: {
          canceladaPorId: actorId,
          canceladaPor: await autorDe(tx, negocioId, actorId),
          canceladaEn: new Date(),
        },
      });
      if (!count) throw yaCerrada('CANCELADA');
      await registrarActividad(tx, negocioId, {
        accion: 'reserva.cancelar',
        usuarioId: actorId,
        entidadId: id,
        entidad: conVariante(reserva.producto).slice(0, 255),
        antes: {
          cantidadReservada: textoCantidad(reserva.cantidad),
          referencia: reserva.referencia,
          reservadoHasta: textoDia(aDia(reserva.vencimiento)!),
          sucursales: [reserva.sucursal.nombre],
        },
      });
    });
  }
}

const yaCerrada = (estado: 'VENCIDA' | 'CANCELADA') =>
  new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    codigo: 'RESERVA_CERRADA',
    message:
      estado === 'VENCIDA'
        ? 'Esta reserva ya venció: la cantidad ya está disponible'
        : 'Esta reserva ya se canceló',
  });
