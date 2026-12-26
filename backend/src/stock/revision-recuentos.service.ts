import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  autorDe,
  registrarActividad,
} from '../auditoria/registrar-actividad.js';
import { type EstadoRecuento, Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { conVariante } from '../productos/variantes.js';
import { STOCK_MAXIMO } from './dto/ajustar-stock.dto.js';
import type { AprobarRecuentoDto, RecontarDto } from './dto/recuentos.dto.js';
import {
  ajustadoDespues,
  DIFERENCIA,
  RecuentosService,
} from './recuentos.service.js';
import {
  bloquearStock,
  registrarMovimientos,
} from './registrar-movimientos.js';

// Cuántos productos van en cada consulta: un recuento puede ser de todo el catálogo.
const POR_TANDA = 2000;

const enTandas = <T>(lista: T[]) =>
  Array.from({ length: Math.ceil(lista.length / POR_TANDA) }, (_, i) =>
    lista.slice(i * POR_TANDA, (i + 1) * POR_TANDA),
  );

// Qué hacer con un recuento finalizado (HU-02-34): aprobarlo y ajustar el stock, volver
// a contar algunos productos o descartarlo.
@Injectable()
export class RevisionRecuentosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly recuentos: RecuentosService,
  ) {}

  // Ajusta todas las diferencias o ninguna. Suma o resta la diferencia, no fija lo
  // contado: así cuenta lo que se vendió o se movió después de contar cada producto. Los
  // que quedaron sin contar no se tocan.
  async aprobar(
    negocioId: string,
    actorId: string,
    id: string,
    { finalizadoEn, aunqueAjustados }: AprobarRecuentoDto,
  ) {
    const recuento = await this.recuentos.buscarParaRevisar(
      negocioId,
      actorId,
      id,
    );
    const { sucursal } = recuento;
    const db = this.prisma.deEmpresa(negocioId);
    // Mientras siga finalizado, lo contado no cambia. Si cambia antes de bloquearlo, se
    // rechaza.
    const contados = await db.recuentoItem.findMany({
      where: { recuentoId: id, contado: { not: null } },
      orderBy: { productoId: 'asc' },
      select: { productoId: true, contado: true, stockAlContar: true },
    });
    const ajustes = contados
      .map(({ productoId, contado, stockAlContar }) => ({
        productoId,
        cantidad: contado!.minus(stockAlContar!),
      }))
      .filter(({ cantidad }) => !cantidad.isZero());

    return db.$transaction(
      async (tx) => {
        // Siempre en este orden, para no trabarse con otra operación: el stock y el
        // recuento.
        const stock = new Map<string, Prisma.Decimal>();
        for (const tanda of enTandas(ajustes)) {
          const hay = await bloquearStock(
            tx,
            negocioId,
            sucursal.id,
            tanda.map((a) => a.productoId),
          );
          for (const [productoId, cantidad] of hay) {
            stock.set(productoId, cantidad);
          }
        }
        await exigirPorRevisar(tx, negocioId, id, finalizadoEn);
        if (!aunqueAjustados) {
          await exigirSinAjustar(tx, negocioId, id, sucursal);
        }
        const excedido = ajustes.find(({ productoId, cantidad }) =>
          stock.get(productoId)!.plus(cantidad).abs().gt(STOCK_MAXIMO),
        );
        if (excedido) {
          const producto = await tx.producto.findFirstOrThrow({
            where: { id: excedido.productoId },
            select: { nombre: true, variante: true },
          });
          throw new ConflictException(
            `El stock de ${conVariante(producto)} quedaría demasiado alto: pedí que se vuelva a contar`,
          );
        }

        const enNegativo: string[] = [];
        for (const movimientos of enTandas(ajustes)) {
          const resultado = await registrarMovimientos(tx, negocioId, {
            tipo: 'AJUSTE',
            sucursalId: sucursal.id,
            usuarioId: actorId,
            motivo: 'DIFERENCIA_DE_RECUENTO',
            recuentoId: id,
            // Se cuenta el producto, no cada lote (HU-02-39): lo que sobra queda sin lote.
            permitirSinLote: true,
            movimientos,
          });
          enNegativo.push(...resultado.enNegativo);
        }
        // El valor de las diferencias queda con el costo de hoy.
        await tx.$executeRaw`
          UPDATE recuento_items i
          JOIN productos p ON p.id = i.producto_id
          SET i.costo = p.precio_costo
          WHERE i.negocio_id = ${negocioId} AND i.recuento_id = ${id}`;
        await this.resolver(tx, negocioId, actorId, id, 'APROBADO');
        await registrarActividad(tx, negocioId, {
          accion: 'recuento.aprobar',
          usuarioId: actorId,
          entidadId: id,
          entidad: sucursal.nombre,
          despues: {
            categoria: recuento.categoria,
            productosAjustados: ajustes.length,
          },
        });
        return { ajustados: ajustes.length, enNegativo: enNegativo.length };
      },
      { timeout: 30_000 },
    );
  }

  // Vuelve a quedar en curso. Lo contado de los elegidos se borra; lo de los demás queda.
  async recontar(
    negocioId: string,
    actorId: string,
    id: string,
    { finalizadoEn, productoIds }: RecontarDto,
  ) {
    const recuento = await this.recuentos.buscarParaRevisar(
      negocioId,
      actorId,
      id,
    );
    const where = { recuentoId: id, productoId: { in: productoIds } };
    await this.prisma.deEmpresa(negocioId).$transaction(async (tx) => {
      await exigirPorRevisar(tx, negocioId, id, finalizadoEn);
      if ((await tx.recuentoItem.count({ where })) !== productoIds.length) {
        throw new NotFoundException(
          'Alguno de los productos elegidos no está en el recuento',
        );
      }
      await tx.recuentoContador.deleteMany({ where });
      await tx.recuentoItem.updateMany({
        where,
        data: {
          contado: null,
          stockAlContar: null,
          contadoEn: null,
          recontar: true,
        },
      });
      await tx.recuento.update({
        where: { id },
        data: {
          estado: 'EN_CURSO',
          cerradoPorId: null,
          cerradoPor: null,
          cerradoEn: null,
        },
      });
      await registrarActividad(tx, negocioId, {
        accion: 'recuento.recontar',
        usuarioId: actorId,
        entidadId: id,
        entidad: recuento.sucursal.nombre,
        despues: {
          categoria: recuento.categoria,
          productosARecontar: productoIds.length,
        },
      });
    });
  }

  // No se usa: el stock queda como está. Lo contado se sigue viendo.
  async descartar(negocioId: string, actorId: string, id: string) {
    const recuento = await this.recuentos.buscarParaRevisar(
      negocioId,
      actorId,
      id,
    );
    await this.prisma.deEmpresa(negocioId).$transaction(async (tx) => {
      await exigirPorRevisar(tx, negocioId, id);
      await this.resolver(tx, negocioId, actorId, id, 'DESCARTADO');
      await registrarActividad(tx, negocioId, {
        accion: 'recuento.descartar',
        usuarioId: actorId,
        entidadId: id,
        entidad: recuento.sucursal.nombre,
        despues: { categoria: recuento.categoria },
      });
    });
  }

  private async resolver(
    tx: Prisma.TransactionClient,
    negocioId: string,
    actorId: string,
    id: string,
    estado: Extract<EstadoRecuento, 'APROBADO' | 'DESCARTADO'>,
  ) {
    await tx.recuento.update({
      where: { id },
      data: {
        estado,
        resueltoPorId: actorId,
        resueltoPor: await autorDe(tx, negocioId, actorId),
        resueltoEn: new Date(),
      },
    });
  }
}

const RESUELTO: Record<EstadoRecuento, string> = {
  EN_CURSO: 'Este recuento se está volviendo a contar',
  // Se volvió a contar y a finalizar mientras se revisaba.
  FINALIZADO: 'El recuento cambió mientras lo revisabas: miralo de nuevo',
  CANCELADO: 'Este recuento se canceló',
  APROBADO: 'Este recuento ya se aprobó',
  DESCARTADO: 'Este recuento se descartó',
};

// Si dos personas lo resuelven a la vez, vale la primera.
async function exigirPorRevisar(
  tx: Prisma.TransactionClient,
  negocioId: string,
  id: string,
  finalizadoEn?: string,
) {
  const [{ estado, cerradoEn }] = await tx.$queryRaw<
    { estado: EstadoRecuento; cerradoEn: Date | null }[]
  >`SELECT estado, cerrado_en AS cerradoEn FROM recuentos
    WHERE id = ${id} AND negocio_id = ${negocioId}
    FOR UPDATE`;
  const esElMismo =
    !finalizadoEn || cerradoEn?.getTime() === new Date(finalizadoEn).getTime();
  if (estado === 'FINALIZADO' && esElMismo) return;
  throw new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    codigo: 'RECUENTO_CAMBIO',
    message: RESUELTO[estado],
  });
}

// Los que se corrigieron con un ajuste después de contarlos hay que confirmarlos: la
// diferencia puede estar ya corregida.
async function exigirSinAjustar(
  tx: Prisma.TransactionClient,
  negocioId: string,
  id: string,
  sucursal: { id: string },
) {
  const [{ cuantos }] = await tx.$queryRaw<{ cuantos: bigint }[]>(Prisma.sql`
    SELECT COUNT(*) AS cuantos FROM recuento_items i
    WHERE i.negocio_id = ${negocioId} AND i.recuento_id = ${id}
      AND ${DIFERENCIA} <> 0
      AND ${ajustadoDespues(negocioId, { estado: 'FINALIZADO', sucursal })}`);
  const ajustados = Number(cuantos);
  if (!ajustados) return;
  throw new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    codigo: 'PRODUCTOS_AJUSTADOS',
    ajustados,
    message:
      ajustados === 1
        ? 'A 1 producto se le ajustó el stock después de contarlo'
        : `A ${ajustados} productos se les ajustó el stock después de contarlos`,
  });
}
