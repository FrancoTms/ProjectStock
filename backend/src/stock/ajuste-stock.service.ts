import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { registrarActividad } from '../auditoria/registrar-actividad.js';
import { Prisma, type UnidadMedida } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { coincide } from '../productos/busqueda.js';
import { buscarPorCodigo } from '../productos/por-codigo.js';
import { aPresentacion, PRESENTACIONES } from '../productos/presentaciones.js';
import { errorDeCantidad, textoCantidad } from '../productos/unidades.js';
import { conVariante } from '../productos/variantes.js';
import { AccesoSucursalesService } from '../sucursales/acceso-sucursales.service.js';
import { aUnidades } from './bultos.js';
import {
  type AjustarStockDto,
  type AjustarVariosDto,
  type BuscarParaMoverDto,
  type Operacion,
  type ProductoPorCodigoDto,
  STOCK_MAXIMO,
} from './dto/ajustar-stock.dto.js';
import {
  bloquearStock,
  productoNoDisponible,
  registrarMovimientos,
} from './registrar-movimientos.js';
import { reservadoEn } from './reservas.js';

// Los que se ofrecen al buscar: si no aparece, se escribe algo más.
const MAXIMO_BUSQUEDA = 10;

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
    const {
      id,
      sku,
      nombre,
      variante,
      unidadMedida,
      controlaVencimiento,
      unidades,
      presentacion,
    } = producto;
    const reservado =
      para === 'transferir'
        ? await reservadoEn(db, negocioId, [id], sucursalId)
        : null;
    return {
      id,
      sku,
      nombre,
      variante,
      unidadMedida,
      controlaVencimiento,
      cantidad,
      // Lo que no se puede transferir (HU-02-42). Al ajustar no se mira.
      ...(reservado && { reservado: reservado(id) }),
      unidades,
      presentacion,
    };
  }

  // En qué bultos se puede cargar la cantidad de un producto (HU-02-09).
  async presentaciones(negocioId: string, productoId: string) {
    const producto = await this.prisma.deEmpresa(negocioId).producto.findFirst({
      where: { id: productoId },
      select: { presentaciones: PRESENTACIONES },
    });
    if (!producto) throw new NotFoundException('No encontrado');
    return producto.presentaciones.map(aPresentacion);
  }

  // Los productos activos que se venden, primero los que tienen stock en la
  // sucursal.
  async buscar(
    negocioId: string,
    usuarioId: string,
    { sucursalId, buscar }: BuscarParaMoverDto,
    para: 'ajustar' | 'transferir' = 'ajustar',
  ) {
    await this.acceso.exigirParaOperar(usuarioId, [sucursalId]);
    // Por el SKU del producto que las agrupa aparecen todas sus variantes.
    const filtro = buscar
      ? Prisma.sql`AND ((${coincide(buscar, 'v')}) OR (${coincide(buscar, 'p')}))`
      : Prisma.empty;
    const db = this.prisma.deEmpresa(negocioId);
    const productos = await db.$queryRaw<
      {
        id: string;
        sku: string;
        nombre: string;
        variante: string | null;
        unidadMedida: UnidadMedida;
        // Llega como 0 o 1.
        controlaVencimiento: number;
        cantidad: Prisma.Decimal;
      }[]
    >(Prisma.sql`
      SELECT v.id, v.sku, v.nombre, v.variante, v.unidad_medida AS unidadMedida,
        v.controla_vencimiento AS controlaVencimiento, s.cantidad
      FROM productos v
      JOIN productos p ON p.id = COALESCE(v.producto_padre_id, v.id)
      JOIN stock s ON s.producto_id = v.id AND s.sucursal_id = ${sucursalId}
      WHERE v.negocio_id = ${negocioId} AND v.activo = true ${filtro}
      ORDER BY s.cantidad > 0 DESC, p.nombre, p.id, v.orden_variante, v.id
      LIMIT ${MAXIMO_BUSQUEDA}`);
    const reservado =
      para === 'transferir'
        ? await reservadoEn(
            db,
            negocioId,
            productos.map((p) => p.id),
            sucursalId,
          )
        : null;
    return productos.map((p) => ({
      ...p,
      controlaVencimiento: !!p.controlaVencimiento,
      ...(reservado && { reservado: reservado(p.id) }),
    }));
  }

  async ajustar(
    negocioId: string,
    actorId: string,
    {
      productoId,
      cantidad,
      stockActual,
      bulto,
      lotes,
      loteId,
      ...datos
    }: AjustarStockDto,
  ) {
    const [{ stock, enNegativo }] = await this.ajustarVarios(
      negocioId,
      actorId,
      {
        ...datos,
        productos: [
          { productoId, cantidad, stockActual, bulto, lotes, loteId },
        ],
      },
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
      const porId = new Map(
        productos.map((p) => [
          p.id,
          { nombre: conVariante(p), unidadMedida: p.unidadMedida },
        ]),
      );
      const lineas = (await aUnidades(tx, pedidos, porId)).map((pedido) => ({
        ...pedido,
        ...porId.get(pedido.productoId)!,
        habia: stock.get(pedido.productoId)!,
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
      const ajustes = lineas.map((linea) => {
        const { productoId, nombre, cantidad, habia, detalleBulto } = linea;
        const { lotes, loteId } = linea;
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
        return {
          productoId,
          nombre,
          habia,
          diferencia,
          queda,
          // Al fijar, lo que se movió no es lo que se escribió.
          detalleBulto: operacion === 'FIJAR' ? undefined : detalleBulto,
          // Al fijar puede entrar o salir.
          lotes: diferencia.gt(0) ? lotes : undefined,
          loteId: diferencia.gt(0) ? undefined : loteId,
        };
      });

      const { enNegativo } = await registrarMovimientos(tx, negocioId, {
        tipo: 'AJUSTE',
        sucursalId,
        usuarioId: actorId,
        motivo,
        observacion,
        movimientos: ajustes.map(
          ({ productoId, diferencia, detalleBulto, lotes, loteId }) => ({
            productoId,
            cantidad: diferencia,
            detalleBulto,
            lotes,
            loteId,
          }),
        ),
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
