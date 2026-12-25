import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { registrarActividad } from '../auditoria/registrar-actividad.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { buscarPorCodigo } from '../productos/por-codigo.js';
import { errorDeCantidad, textoCantidad } from '../productos/unidades.js';
import { conVariante } from '../productos/variantes.js';
import { AccesoSucursalesService } from '../sucursales/acceso-sucursales.service.js';
import {
  type AjustarStockDto,
  type AjustarVariosDto,
  type Operacion,
  type ProductoPorCodigoDto,
  STOCK_MAXIMO,
} from './dto/ajustar-stock.dto.js';
import {
  bloquearStock,
  productoNoDisponible,
  registrarMovimientos,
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

// Se confirmó viendo un resultado: si hubo otro movimiento, sería distinto. Con los
// que cambiaron, la pantalla lo vuelve a mostrar.
function exigirSinCambios(
  lineas: {
    productoId: string;
    nombre: string;
    habia: Prisma.Decimal;
    stockActual: number;
  }[],
) {
  const cambiados = lineas.filter((l) => !l.habia.equals(l.stockActual));
  if (!cambiados.length) return;
  const detalle =
    lineas.length > 1
      ? `El stock cambió mientras hacías el ajuste: ${cambiados.map((c) => `${c.nombre} (ahora hay ${textoCantidad(c.habia)})`).join(', ')}`
      : `El stock cambió mientras hacías el ajuste: ahora hay ${textoCantidad(cambiados[0].habia)}`;
  throw new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    codigo: 'STOCK_CAMBIO',
    stockActual: lineas.length > 1 ? undefined : cambiados[0].habia,
    cambiados: cambiados.map(({ productoId, habia }) => ({
      productoId,
      stockActual: habia,
    })),
    message: `${detalle}. Revisá el resultado y volvé a confirmar`,
  });
}

// Ajuste manual del stock en una sucursal, de un producto (HU-02-25) o de varios
// escaneados (HU-02-20).
@Injectable()
export class AjusteStockService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly acceso: AccesoSucursalesService,
  ) {}

  // Uno que no se puede ajustar o transferir se rechaza al escanearlo, no recién al
  // confirmar.
  async porCodigo(
    negocioId: string,
    usuarioId: string,
    { codigo, sucursalId }: ProductoPorCodigoDto,
    para: 'ajustar' | 'transferir' = 'ajustar',
  ) {
    await this.acceso.exigirParaOperar(usuarioId, [sucursalId]);
    const db = this.prisma.deEmpresa(negocioId);
    const producto = await buscarPorCodigo(db, codigo);
    if (producto.conVariantes) {
      throw new ConflictException(
        `${producto.nombre} tiene variantes: escaneá el código de la que querés ${para}`,
      );
    }
    if (!producto.activo) {
      throw new ConflictException(
        `${conVariante(producto)} está inactivo: para ${para}lo hay que reactivarlo`,
      );
    }
    const { cantidad } = await db.stock.findFirstOrThrow({
      where: { productoId: producto.id, sucursalId },
      select: { cantidad: true },
    });
    const { id, sku, nombre, variante, unidadMedida } = producto;
    return { id, sku, nombre, variante, unidadMedida, cantidad };
  }

  async ajustar(
    negocioId: string,
    actorId: string,
    { productoId, cantidad, stockActual, ...datos }: AjustarStockDto,
  ) {
    const [{ stock, enNegativo }] = await this.ajustarVarios(
      negocioId,
      actorId,
      { ...datos, productos: [{ productoId, cantidad, stockActual }] },
    );
    return { stock, enNegativo };
  }

  // Se ajustan todos o ninguno. Devuelve cuánto quedó de cada uno.
  async ajustarVarios(
    negocioId: string,
    actorId: string,
    {
      sucursalId,
      operacion,
      motivo,
      observacion,
      productos: pedidos,
    }: AjustarVariosDto,
  ) {
    const [sucursal] = await this.acceso.exigirParaOperar(actorId, [
      sucursalId,
    ]);

    return this.prisma.deEmpresa(negocioId).$transaction(async (tx) => {
      const ids = pedidos.map((p) => p.productoId);
      const stock = await bloquearStock(tx, negocioId, sucursalId, ids);
      const productos = await tx.producto.findMany({
        where: { id: { in: ids }, activo: true },
        select: { id: true, nombre: true, variante: true, unidadMedida: true },
      });
      if (productos.length !== ids.length) throw productoNoDisponible();
      const porId = new Map(productos.map((p) => [p.id, p]));
      const lineas = pedidos.map((pedido) => ({
        ...pedido,
        habia: stock.get(pedido.productoId)!,
        nombre: conVariante(porId.get(pedido.productoId)!),
        unidadMedida: porId.get(pedido.productoId)!.unidadMedida,
      }));
      // Con varios hay que decir en cuál está el error.
      const rechazar = (nombre: string, mensaje: string) =>
        new BadRequestException(
          lineas.length > 1 ? `${nombre}: ${mensaje}` : mensaje,
        );

      for (const { cantidad, nombre, unidadMedida } of lineas) {
        const error = errorDeCantidad(unidadMedida, cantidad);
        if (error) throw rechazar(nombre, error);
      }
      exigirSinCambios(lineas);
      const ajustes = lineas.map(({ productoId, nombre, cantidad, habia }) => {
        const diferencia = diferenciaDe(operacion, cantidad, habia);
        const queda = habia.plus(diferencia);
        if (diferencia.isZero()) {
          throw rechazar(
            nombre,
            operacion === 'FIJAR'
              ? 'El stock ya es esa cantidad: no hay nada que ajustar'
              : 'La cantidad tiene que ser mayor que 0',
          );
        }
        if (queda.abs().gt(STOCK_MAXIMO)) {
          throw rechazar(nombre, 'El stock resultante es demasiado alto');
        }
        return { productoId, nombre, habia, diferencia, queda };
      });

      const { enNegativo } = await registrarMovimientos(tx, negocioId, {
        tipo: 'AJUSTE',
        sucursalId,
        usuarioId: actorId,
        motivo,
        observacion,
        movimientos: ajustes.map(({ productoId, diferencia }) => ({
          productoId,
          cantidad: diferencia,
        })),
      });
      const uno = ajustes.length === 1 ? ajustes[0] : null;
      await registrarActividad(tx, negocioId, {
        accion: 'stock.ajustar',
        usuarioId: actorId,
        entidadId: uno?.productoId,
        entidad: uno ? uno.nombre.slice(0, 255) : `${ajustes.length} productos`,
        antes: { stock: uno && Number(uno.habia) },
        despues: {
          stock: uno && Number(uno.queda),
          productos: uno
            ? null
            : ajustes.map(
                ({ nombre, habia, queda }) =>
                  `${nombre}: ${textoCantidad(habia)} → ${textoCantidad(queda)}`,
              ),
          motivo,
          observacion,
          sucursales: [sucursal.nombre],
        },
      });
      return ajustes.map(({ productoId, queda }) => ({
        productoId,
        stock: queda,
        enNegativo: enNegativo.includes(productoId),
      }));
    });
  }
}
