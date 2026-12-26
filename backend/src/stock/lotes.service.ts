import { Injectable, NotFoundException } from '@nestjs/common';
import { registrarActividad } from '../auditoria/registrar-actividad.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { textoCantidad } from '../productos/unidades.js';
import { AccesoSucursalesService } from '../sucursales/acceso-sucursales.service.js';
import type { IdentificarLotesDto, VerLotesDto } from './dto/lotes.dto.js';
import { abrirLotes, buscarLotes, sumarLotes, textoDia } from './lotes.js';
import {
  bloquearStock,
  productoNoDisponible,
} from './registrar-movimientos.js';

// Los lotes de un producto (HU-02-39). Entran y salen con los movimientos.
@Injectable()
export class LotesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly acceso: AccesoSucursalesService,
  ) {}

  // Los que hay en una sucursal, para elegir de cuál sale, y cuánto está sin lote.
  async ver(
    negocioId: string,
    usuarioId: string,
    { productoId, sucursalId }: VerLotesDto,
  ) {
    await this.acceso.exigir(usuarioId, sucursalId);
    const db = this.prisma.deEmpresa(negocioId);
    const stock = await db.stock.findFirst({
      where: { productoId, sucursalId },
      select: {
        cantidad: true,
        producto: { select: { controlaVencimiento: true } },
      },
    });
    // De otra empresa, inexistente o el que agrupa variantes, que no lleva stock.
    if (!stock) throw new NotFoundException('No encontrado');
    const { controlaVencimiento } = stock.producto;
    if (!controlaVencimiento) {
      return { controlaVencimiento, lotes: [], sinLote: new Prisma.Decimal(0) };
    }
    const lotes = (await buscarLotes(db, [productoId], [sucursalId])).map(
      ({ productoId: _, sucursalId: __, ...lote }) => lote,
    );
    return {
      controlaVencimiento,
      lotes,
      sinLote: stock.cantidad.minus(sumarLotes(lotes)),
    };
  }

  // Dice de qué lotes es lo que está sin lote. No es un movimiento: la cantidad no cambia.
  async identificar(
    negocioId: string,
    actorId: string,
    { productoId, sucursalId, lotes }: IdentificarLotesDto,
  ) {
    const [sucursal] = await this.acceso.exigirParaOperar(actorId, [
      sucursalId,
    ]);
    return this.prisma.deEmpresa(negocioId).$transaction(async (tx) => {
      const stock = await bloquearStock(tx, negocioId, sucursalId, [
        productoId,
      ]);
      if (
        !(await tx.producto.count({ where: { id: productoId, activo: true } }))
      ) {
        throw productoNoDisponible();
      }
      const libro = await abrirLotes(tx, negocioId, sucursalId, stock);
      const { nombre, sinLote } = libro.identificar(productoId, lotes);
      await libro.guardar();
      await registrarActividad(tx, negocioId, {
        accion: 'stock.identificar_lotes',
        usuarioId: actorId,
        entidadId: productoId,
        entidad: nombre.slice(0, 255),
        despues: {
          lotes: lotes.map(
            ({ codigo, vencimiento, cantidad }) =>
              `${codigo} (vence ${textoDia(vencimiento)}): ${textoCantidad(cantidad)}`,
          ),
          sucursales: [sucursal.nombre],
        },
      });
      return { sinLote };
    });
  }
}
