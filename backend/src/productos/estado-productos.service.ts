import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { registrarActividad } from '../auditoria/registrar-actividad.js';
import { Prisma } from '../generated/prisma/client.js';
import { PermisosService } from '../permisos/permisos.service.js';
import { ControlPlanService } from '../planes/control-plan.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AccesoSucursalesService } from '../sucursales/acceso-sucursales.service.js';
import type { CambiarEstadoProductoDto } from './dto/cambiar-estado-producto.dto.js';
import { codigoEnUso } from './identificadores.js';
import { conVariante } from './variantes.js';

// Baja y reactivación (HU-02-05). La baja es lógica: conserva el stock y los
// movimientos. Las variantes cambian junto con el producto que las agrupa.
@Injectable()
export class EstadoProductosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly control: ControlPlanService,
    private readonly permisos: PermisosService,
    private readonly acceso: AccesoSucursalesService,
  ) {}

  // Lo que queda en cada sucursal, para advertirlo antes de desactivarlo.
  async stockRestante(negocioId: string, usuarioId: string, id: string) {
    const db = this.prisma.deEmpresa(negocioId);
    await this.leer(db, id);
    const { permisos } = await this.permisos.delUsuario(usuarioId);
    const visibles = permisos.includes('stock.ver')
      ? await this.acceso.disponibles(usuarioId)
      : [];
    const filas = await db.stock.findMany({
      // Un negativo también es algo por resolver.
      where: {
        producto: { OR: [{ id }, { productoPadreId: id }] },
        cantidad: { not: 0 },
      },
      orderBy: { producto: { ordenVariante: 'asc' } },
      select: {
        sucursalId: true,
        cantidad: true,
        producto: { select: { id: true, variante: true } },
      },
    });
    return {
      // En el orden del selector: la principal primero.
      sucursales: visibles.flatMap((sucursal) => {
        const suyas = filas.filter((f) => f.sucursalId === sucursal.id);
        if (!suyas.length) return [];
        return {
          id: sucursal.id,
          nombre: sucursal.nombre,
          cantidad: Prisma.Decimal.sum(...suyas.map((f) => f.cantidad)),
          variantes: suyas.flatMap(({ producto, cantidad }) =>
            producto.variante === null
              ? []
              : { id: producto.id, variante: producto.variante, cantidad },
          ),
        };
      }),
      // Hay más donde este usuario no lo puede ver.
      enOtras: filas.some(
        (f) => !visibles.some((sucursal) => sucursal.id === f.sucursalId),
      ),
    };
  }

  async cambiar(
    negocioId: string,
    actorId: string,
    id: string,
    { activo, aunqueTengaStock }: CambiarEstadoProductoDto,
  ) {
    // conCupo() atiende de a una las altas, las ediciones y las bajas: un código de
    // barras no puede quedar en dos productos activos.
    return this.control.conCupo(negocioId, [], async (tx) => {
      const producto = await this.leer(tx, id);
      const datos = { id, nombre: producto.nombre, activo };
      if (producto.activo === activo) return datos;

      const propios = [id, ...producto.variantes.map((v) => v.id)];
      if (activo) await this.exigirCodigosPropios(tx, propios);
      else {
        const conStock = await this.bloquearStock(tx, negocioId, propios);
        if (conStock && !aunqueTengaStock) {
          throw new ConflictException({
            statusCode: 409,
            error: 'Conflict',
            codigo: 'PRODUCTO_CON_STOCK',
            message: `${producto.nombre} todavía tiene stock: revisá cuánto queda antes de desactivarlo`,
          });
        }
      }
      // También cambia actualizadoEn: a quien lo esté editando se le avisa.
      await tx.producto.updateMany({
        where: { id: { in: propios } },
        data: { activo },
      });
      await registrarActividad(tx, negocioId, {
        accion: activo ? 'producto.reactivar' : 'producto.desactivar',
        usuarioId: actorId,
        entidadId: id,
        entidad: producto.nombre,
        antes: { activo: !activo },
        despues: { activo },
      });
      return datos;
    });
  }

  // Una variante cambia desde el producto que la agrupa: acá no se encuentra.
  private async leer(db: Prisma.TransactionClient, id: string) {
    const producto = await db.producto.findFirst({
      where: { id, productoPadreId: null },
      select: {
        nombre: true,
        activo: true,
        variantes: { select: { id: true } },
      },
    });
    if (!producto) throw new NotFoundException('No encontrado');
    return producto;
  }

  // Si hay un movimiento a la vez, o se lo ve acá o espera y ya encuentra el producto
  // inactivo.
  private async bloquearStock(
    tx: Prisma.TransactionClient,
    negocioId: string,
    productoIds: string[],
  ) {
    const filas = await tx.$queryRaw<{ cantidad: Prisma.Decimal }[]>(Prisma.sql`
      SELECT cantidad FROM stock
      WHERE negocio_id = ${negocioId}
        AND producto_id IN (${Prisma.join(productoIds)})
      ORDER BY producto_id, sucursal_id
      FOR UPDATE`);
    return filas.some(({ cantidad }) => !cantidad.isZero());
  }

  // Mientras estuvo inactivo, otro producto pudo tomar su código de barras.
  private async exigirCodigosPropios(
    tx: Prisma.TransactionClient,
    propios: string[],
  ) {
    const codigos = await tx.codigoBarras.findMany({
      where: { productoId: { in: propios } },
      select: { codigo: true },
    });
    const otro = await codigoEnUso(
      tx,
      codigos.map((c) => c.codigo),
      propios,
    );
    if (!otro) return;
    throw new ConflictException({
      statusCode: 409,
      error: 'Conflict',
      codigo: 'CODIGO_BARRAS_REPETIDO',
      message: `No se puede reactivar: su código de barras ${otro.codigo} ahora lo usa "${conVariante(otro.producto)}" (SKU ${otro.producto.sku}). Cambiá el código de uno de los dos y volvé a intentar`,
    });
  }
}
