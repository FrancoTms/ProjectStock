import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { registrarActividad } from '../auditoria/registrar-actividad.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { errorDeCantidad } from '../productos/unidades.js';
import { conVariante } from '../productos/variantes.js';
import { AccesoSucursalesService } from '../sucursales/acceso-sucursales.service.js';
import { resolverAlertas } from './alertas.js';
import type { DefinirLimitesDto } from './dto/definir-limites.dto.js';

type Limites = { minimo: number | null; maximo: number | null };
type FilaDeLimites = {
  productoId: string;
  sucursalId: string;
  minimo: Prisma.Decimal | null;
  maximo: Prisma.Decimal | null;
};

const aNumero = (valor: Prisma.Decimal | null) =>
  valor === null ? null : Number(valor);

const texto = (valor: number) =>
  valor.toLocaleString('es-AR', { maximumFractionDigits: 3 });

// Para el registro de actividad: el valor que tenían todos o, si no era el mismo, que
// eran distintos.
const enComun = (valores: (number | null)[]) =>
  new Set(valores).size > 1 ? 'Distintos valores' : valores[0];

// Stock mínimo y máximo de cada producto en cada sucursal (HU-02-35).
@Injectable()
export class LimitesStockService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly acceso: AccesoSucursalesService,
  ) {}

  // Se cambian todos o ninguno.
  async definir(
    negocioId: string,
    actorId: string,
    { productoIds, sucursalIds, minimo, maximo }: DefinirLimitesDto,
  ) {
    if (minimo === undefined && maximo === undefined) {
      throw new BadRequestException('Ingresá el mínimo, el máximo o los dos');
    }
    const elegidas = await this.acceso.exigirParaOperar(actorId, sucursalIds);
    const sucursales = new Map(elegidas.map((s) => [s.id, s.nombre]));

    await this.prisma.deEmpresa(negocioId).$transaction(async (tx) => {
      // Bloquea las filas: si solo viene uno de los dos, se compara con el otro que
      // está guardado. Tiene que ser la primera consulta de la transacción.
      const filas = await tx.$queryRaw<FilaDeLimites[]>(Prisma.sql`
        SELECT producto_id AS productoId, sucursal_id AS sucursalId,
          stock_minimo AS minimo, stock_maximo AS maximo
        FROM stock
        WHERE negocio_id = ${negocioId}
          AND producto_id IN (${Prisma.join(productoIds)})
          AND sucursal_id IN (${Prisma.join(sucursalIds)})
        ORDER BY producto_id, sucursal_id
        FOR UPDATE`);
      // De otra empresa, inexistente o el que agrupa variantes, que no lleva stock.
      if (filas.length !== productoIds.length * sucursalIds.length) {
        throw new NotFoundException(
          'Alguno de los productos elegidos ya no está disponible',
        );
      }
      const productos = await tx.producto.findMany({
        where: { id: { in: productoIds } },
        orderBy: [{ nombre: 'asc' }, { ordenVariante: 'asc' }],
        select: { id: true, nombre: true, variante: true, unidadMedida: true },
      });
      const nombres = new Map(productos.map((p) => [p.id, conVariante(p)]));
      for (const { id, unidadMedida } of productos) {
        for (const valor of [minimo, maximo]) {
          const error =
            typeof valor === 'number' && errorDeCantidad(unidadMedida, valor);
          if (error) {
            throw new BadRequestException(`${nombres.get(id)}: ${error}`);
          }
        }
      }

      const cambios = filas.map((fila) => {
        const antes: Limites = {
          minimo: aNumero(fila.minimo),
          maximo: aNumero(fila.maximo),
        };
        const despues: Limites = {
          minimo: minimo === undefined ? antes.minimo : minimo,
          maximo: maximo === undefined ? antes.maximo : maximo,
        };
        return { ...fila, antes, despues };
      });
      for (const { productoId, sucursalId, despues } of cambios) {
        if (despues.minimo === null || despues.maximo === null) continue;
        if (despues.maximo >= despues.minimo) continue;
        // Si vienen los dos, el error es del pedido y no de un producto.
        throw new BadRequestException(
          minimo !== undefined && maximo !== undefined
            ? 'El máximo no puede ser menor que el mínimo'
            : `${nombres.get(productoId)} en ${sucursales.get(sucursalId)}: el máximo (${texto(despues.maximo)}) no puede ser menor que el mínimo (${texto(despues.minimo)})`,
        );
      }

      const reales = cambios.filter(
        ({ antes, despues }) =>
          antes.minimo !== despues.minimo || antes.maximo !== despues.maximo,
      );
      if (!reales.length) return;
      await tx.stock.updateMany({
        where: {
          productoId: { in: productoIds },
          sucursalId: { in: sucursalIds },
        },
        data: { minimo, maximo },
      });
      await resolverAlertas(tx, negocioId, productoIds, sucursalIds);

      const cambiados = productos.filter((p) =>
        reales.some((r) => r.productoId === p.id),
      );
      const uno = cambiados.length === 1 ? cambiados[0] : null;
      await registrarActividad(tx, negocioId, {
        accion: 'stock.definir_limites',
        usuarioId: actorId,
        entidadId: uno?.id,
        entidad: uno
          ? conVariante(uno).slice(0, 255)
          : `${cambiados.length} productos`,
        antes: {
          stockMinimo: enComun(reales.map((r) => r.antes.minimo)),
          stockMaximo: enComun(reales.map((r) => r.antes.maximo)),
        },
        despues: {
          stockMinimo: enComun(reales.map((r) => r.despues.minimo)),
          stockMaximo: enComun(reales.map((r) => r.despues.maximo)),
          productos: uno ? null : cambiados.map(conVariante),
          sucursales: sucursalIds
            .filter((id) => reales.some((r) => r.sucursalId === id))
            .map((id) => sucursales.get(id) ?? ''),
        },
      });
    });
  }
}
