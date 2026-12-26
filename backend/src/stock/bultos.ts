import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Prisma, UnidadMedida } from '../generated/prisma/client.js';
import { nombrePresentacion } from '../productos/presentaciones.js';
import { STOCK_MAXIMO } from './dto/ajustar-stock.dto.js';
import type { BultoDto } from './dto/bulto.dto.js';

// Cantidades que se cargan por bulto (HU-02-09).

type Pedido = {
  productoId: string;
  cantidad: number;
  bulto?: BultoDto | null;
};

// Lo que guarda el movimiento para saber cómo se cargó.
export type DetalleBulto = { bultos: number; presentacion: string };

// Pasa a la unidad de cada producto las cantidades que vienen por bulto. El stock se lleva
// siempre en esa unidad: después de esto, todo sigue igual que si se hubiera escrito así.
export async function aUnidades<T extends Pedido>(
  tx: Prisma.TransactionClient,
  pedidos: T[],
  // Cada producto, con el nombre para decir en cuál está el error.
  productos: Map<string, { nombre: string; unidadMedida: UnidadMedida }>,
): Promise<(T & { detalleBulto?: DetalleBulto })[]> {
  const ids = pedidos.flatMap((p) => p.bulto?.presentacionId ?? []);
  if (!ids.length) return pedidos;
  const presentaciones = await tx.presentacion.findMany({
    where: { id: { in: ids } },
    select: { id: true, productoId: true, nombre: true, unidades: true },
  });
  return pedidos.map((pedido) => {
    const { productoId, cantidad: bultos, bulto } = pedido;
    if (!bulto) return pedido;
    const { nombre, unidadMedida } = productos.get(productoId)!;
    const presentacion = presentaciones.find(
      (p) => p.id === bulto.presentacionId && p.productoId === productoId,
    );
    if (!presentacion?.unidades.eq(bulto.unidades)) {
      throw new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        codigo: 'PRESENTACION_CAMBIO',
        productoId,
        message: `${nombre}: la presentación cambió mientras cargabas la cantidad. Revisala y volvé a confirmar`,
      });
    }
    if (!Number.isInteger(bultos)) {
      throw new BadRequestException(
        `${nombre}: la cantidad de bultos tiene que ser entera`,
      );
    }
    const cantidad = presentacion.unidades.times(bultos).toNumber();
    if (cantidad > STOCK_MAXIMO) {
      throw new BadRequestException(`${nombre}: la cantidad es demasiado alta`);
    }
    return {
      ...pedido,
      cantidad,
      detalleBulto: {
        bultos,
        presentacion: nombrePresentacion(presentacion, unidadMedida),
      },
    };
  });
}
