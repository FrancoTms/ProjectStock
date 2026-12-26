import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { registrarActividad } from '../auditoria/registrar-actividad.js';
import type { TipoMovimiento } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { textoConUnidad } from '../productos/unidades.js';
import { conVariante } from '../productos/variantes.js';
import { AccesoSucursalesService } from '../sucursales/acceso-sucursales.service.js';
import { esManual } from './anulaciones.js';
import { STOCK_MAXIMO } from './dto/ajustar-stock.dto.js';
import { MOTIVOS, TIPOS } from './historial-stock.service.js';
import { aLotes, LOTES_DE_MOVIMIENTO } from './lotes.js';
import {
  bloquearStock,
  registrarMovimientos,
} from './registrar-movimientos.js';

// Revierte un ajuste o una merma cargados por error (HU-02-30): crea el movimiento
// inverso, vinculado al original. Los dos quedan en el historial.
@Injectable()
export class AnulacionMovimientosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly acceso: AccesoSucursalesService,
  ) {}

  async anular(negocioId: string, actorId: string, id: string, motivo: string) {
    const db = this.prisma.deEmpresa(negocioId);
    // Nada de esto cambia después de guardado.
    const movimiento = await db.movimientoStock.findFirst({
      where: { id },
      select: {
        tipo: true,
        motivo: true,
        cantidad: true,
        productoId: true,
        sucursalId: true,
        recuentoId: true,
        transferenciaId: true,
        lotes: LOTES_DE_MOVIMIENTO,
      },
    });
    if (!movimiento) throw new NotFoundException('No encontrado');
    const { productoId, sucursalId } = movimiento;
    const [sucursal] = await this.acceso.exigirParaOperar(actorId, [
      sucursalId,
    ]);
    if (!esManual(movimiento)) {
      throw new ConflictException(porQueNo(movimiento));
    }

    return db.$transaction(async (tx) => {
      // Si lo anulan dos personas a la vez, la segunda espera y ve la primera.
      const stock = await bloquearStock(tx, negocioId, sucursalId, [
        productoId,
      ]);
      if (await tx.movimientoStock.findFirst({ where: { anulaId: id } })) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          codigo: 'MOVIMIENTO_ANULADO',
          message: 'Este movimiento ya se anuló',
        });
      }
      const producto = await tx.producto.findFirstOrThrow({
        where: { id: productoId },
        select: {
          nombre: true,
          variante: true,
          unidadMedida: true,
          activo: true,
        },
      });
      const nombre = conVariante(producto);
      // Igual que en un ajuste.
      if (!producto.activo) {
        throw new ConflictException(
          `${nombre} está inactivo: para anular el movimiento hay que reactivarlo`,
        );
      }
      const habia = stock.get(productoId)!;
      const cantidad = movimiento.cantidad.negated();
      const queda = habia.plus(cantidad);
      if (queda.abs().gt(STOCK_MAXIMO)) {
        throw new ConflictException('El stock resultante es demasiado alto');
      }

      const { enNegativo } = await registrarMovimientos(tx, negocioId, {
        tipo: 'ANULACION',
        sucursalId,
        usuarioId: actorId,
        observacion: motivo,
        anulaId: id,
        // Vuelve a los mismos lotes. Si de uno ya salió, se sigue con los que vencen antes.
        permitirSinLote: true,
        movimientos: [
          {
            productoId,
            cantidad,
            lotes: aLotes(movimiento.lotes).map((lote) => ({
              ...lote,
              cantidad: lote.cantidad.abs(),
            })),
          },
        ],
      });
      const signo = movimiento.cantidad.gt(0) ? '+' : '';
      const que = [
        TIPOS[movimiento.tipo],
        movimiento.motivo && MOTIVOS[movimiento.motivo].toLowerCase(),
      ]
        .filter(Boolean)
        .join(': ');
      await registrarActividad(tx, negocioId, {
        accion: 'stock.anular_movimiento',
        usuarioId: actorId,
        entidadId: productoId,
        entidad: nombre.slice(0, 255),
        antes: { stock: Number(habia) },
        despues: {
          movimientoAnulado: `${que} (${signo}${textoConUnidad(movimiento.cantidad, producto.unidadMedida)})`,
          stock: Number(queda),
          observacion: motivo,
          sucursales: [sucursal.nombre],
        },
      });
      return { stock: queda, enNegativo: enNegativo.length > 0 };
    });
  }
}

function porQueNo({
  tipo,
  recuentoId,
}: {
  tipo: TipoMovimiento;
  recuentoId: string | null;
}) {
  if (tipo === 'ANULACION') {
    return 'Una anulación no se puede anular: si hace falta, volvé a cargar el movimiento';
  }
  if (recuentoId) {
    return 'Este ajuste es de un recuento aprobado: corregí el stock con un ajuste';
  }
  if (tipo === 'MERMA') {
    return 'Esta merma es de una transferencia que llegó con diferencias: corregí el stock con un ajuste';
  }
  if (tipo === 'CARGA_INICIAL') {
    return 'La carga inicial no se anula: corregí el stock con un ajuste';
  }
  return 'Este movimiento se anula desde la operación que lo originó';
}
