import { Injectable, NotFoundException } from '@nestjs/common';
import { registrarActividad } from '../auditoria/registrar-actividad.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { conVariante } from '../productos/variantes.js';
import { AccesoSucursalesService } from '../sucursales/acceso-sucursales.service.js';
import type { DefinirUbicacionDto } from './dto/definir-ubicacion.dto.js';

// En qué góndola o estante está cada producto en cada sucursal (HU-02-43).
@Injectable()
export class UbicacionStockService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly acceso: AccesoSucursalesService,
  ) {}

  async definir(
    negocioId: string,
    actorId: string,
    { productoId, sucursalId, ubicacion }: DefinirUbicacionDto,
  ) {
    const [sucursal] = await this.acceso.exigirParaOperar(actorId, [
      sucursalId,
    ]);
    await this.prisma.deEmpresa(negocioId).$transaction(async (tx) => {
      const fila = await tx.stock.findFirst({
        where: { productoId, sucursalId },
        select: {
          ubicacion: true,
          producto: { select: { nombre: true, variante: true } },
        },
      });
      // De otra empresa, inexistente o el que agrupa variantes, que no lleva stock.
      if (!fila) throw new NotFoundException('No encontrado');
      if (fila.ubicacion === ubicacion) return;

      await tx.stock.updateMany({
        where: { productoId, sucursalId },
        data: { ubicacion },
      });
      await registrarActividad(tx, negocioId, {
        accion: 'stock.definir_ubicacion',
        usuarioId: actorId,
        entidadId: productoId,
        entidad: conVariante(fila.producto).slice(0, 255),
        antes: { ubicacion: fila.ubicacion },
        despues: { ubicacion, sucursales: [sucursal.nombre] },
      });
    });
  }
}
