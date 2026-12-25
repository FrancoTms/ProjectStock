import { Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { finDelDia, sumarDias } from '../planes/vencimiento.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { POR_PAGINA } from './busqueda.js';
import type { FiltrosPreciosDto } from './dto/filtros-precios.dto.js';
import { margenDe } from './precios.js';

// Historial de precios de un producto (HU-02-13). No hay forma de editarlo ni de borrarlo:
// se escribe solo con registrarPrecios().
@Injectable()
export class HistorialPreciosService {
  constructor(private readonly prisma: PrismaService) {}

  // Los últimos primero. Con variantes, también los de las que tienen precio propio.
  async listar(
    negocioId: string,
    id: string,
    { desde, hasta, pagina: pedida = 1 }: FiltrosPreciosDto,
  ) {
    const db = this.prisma.deEmpresa(negocioId);
    // Una variante se ve en el producto que la agrupa: acá no se encuentra.
    const producto = await db.producto.findFirst({
      where: { id, productoPadreId: null },
      select: { id: true, nombre: true, conVariantes: true },
    });
    if (!producto) throw new NotFoundException('No encontrado');
    const { zonaHoraria } = await db.negocio.findFirstOrThrow({
      select: { zonaHoraria: true },
    });

    const where = {
      producto: { OR: [{ id }, { productoPadreId: id }] },
      // Los días son los de la empresa, completos.
      creadoEn: {
        gt: desde ? finDelDia(sumarDias(desde, -1), zonaHoraria) : undefined,
        lte: hasta ? finDelDia(hasta, zonaHoraria) : undefined,
      },
    } satisfies Prisma.HistorialPrecioWhereInput;
    const total = await db.historialPrecio.count({ where });
    const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
    // Si quedaron menos páginas que la pedida, se muestra la última.
    const pagina = Math.min(pedida, paginas);
    const cambios = await db.historialPrecio.findMany({
      where,
      // De un mismo cambio, primero el producto y después sus variantes.
      orderBy: [
        { creadoEn: 'desc' },
        { producto: { ordenVariante: 'asc' } },
        { id: 'desc' },
      ],
      skip: (pagina - 1) * POR_PAGINA,
      take: POR_PAGINA,
      select: {
        id: true,
        origen: true,
        costoAnterior: true,
        costoNuevo: true,
        precioAnterior: true,
        precioNuevo: true,
        autor: true,
        creadoEn: true,
        producto: { select: { variante: true } },
      },
    });
    return {
      producto,
      cambios: cambios.map(({ producto, ...datos }) => ({
        ...datos,
        variante: producto.variante,
        margenAnterior: margenDe(datos.precioAnterior, datos.costoAnterior),
        margenNuevo: margenDe(datos.precioNuevo, datos.costoNuevo),
      })),
      total,
      pagina,
      paginas,
    };
  }
}
