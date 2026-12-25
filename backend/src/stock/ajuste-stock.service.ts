import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { registrarActividad } from '../auditoria/registrar-actividad.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { errorDeCantidad } from '../productos/unidades.js';
import { conVariante } from '../productos/variantes.js';
import { AccesoSucursalesService } from '../sucursales/acceso-sucursales.service.js';
import {
  type AjustarStockDto,
  type Operacion,
  STOCK_MAXIMO,
} from './dto/ajustar-stock.dto.js';
import {
  bloquearStock,
  productoNoDisponible,
  registrarMovimientos,
  textoCantidad,
} from './registrar-movimientos.js';

// Lo que entra (+) o sale (-) para cumplir lo que se pidió.
const diferenciaDe = (
  operacion: Operacion,
  cantidad: number,
  habia: Prisma.Decimal,
) => {
  if (operacion === 'FIJAR') return new Prisma.Decimal(cantidad).minus(habia);
  return new Prisma.Decimal(operacion === 'SUMAR' ? cantidad : -cantidad);
};

// Ajuste manual del stock de un producto en una sucursal (HU-02-25).
@Injectable()
export class AjusteStockService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly acceso: AccesoSucursalesService,
  ) {}

  async ajustar(
    negocioId: string,
    actorId: string,
    {
      sucursalId,
      productoId,
      operacion,
      cantidad,
      stockActual,
      motivo,
      observacion,
    }: AjustarStockDto,
  ) {
    const [sucursal] = await this.acceso.exigirParaOperar(actorId, [
      sucursalId,
    ]);

    return this.prisma.deEmpresa(negocioId).$transaction(async (tx) => {
      const stock = await bloquearStock(tx, negocioId, sucursalId, [
        productoId,
      ]);
      const habia = stock.get(productoId)!;
      const producto = await tx.producto.findFirst({
        where: { id: productoId, activo: true },
        select: { nombre: true, variante: true, unidadMedida: true },
      });
      if (!producto) throw productoNoDisponible();
      const error = errorDeCantidad(producto.unidadMedida, cantidad);
      if (error) throw new BadRequestException(error);
      // Se confirmó viendo un resultado: si hubo otro movimiento, sería distinto.
      if (!habia.equals(stockActual)) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          codigo: 'STOCK_CAMBIO',
          stockActual: habia,
          message: `El stock cambió mientras hacías el ajuste: ahora hay ${textoCantidad(habia)}. Revisá el resultado y volvé a confirmar`,
        });
      }

      const diferencia = diferenciaDe(operacion, cantidad, habia);
      if (diferencia.isZero()) {
        throw new BadRequestException(
          operacion === 'FIJAR'
            ? 'El stock ya es esa cantidad: no hay nada que ajustar'
            : 'La cantidad tiene que ser mayor que 0',
        );
      }
      const queda = habia.plus(diferencia);
      if (queda.abs().gt(STOCK_MAXIMO)) {
        throw new BadRequestException('El stock resultante es demasiado alto');
      }

      const { enNegativo } = await registrarMovimientos(tx, negocioId, {
        tipo: 'AJUSTE',
        sucursalId,
        usuarioId: actorId,
        motivo,
        observacion,
        movimientos: [{ productoId, cantidad: diferencia }],
      });
      await registrarActividad(tx, negocioId, {
        accion: 'stock.ajustar',
        usuarioId: actorId,
        entidadId: productoId,
        entidad: conVariante(producto).slice(0, 255),
        antes: { stock: Number(habia) },
        despues: {
          stock: Number(queda),
          motivo,
          observacion,
          sucursales: [sucursal.nombre],
        },
      });
      return { stock: queda, enNegativo: enNegativo.length > 0 };
    });
  }
}
