import { ConflictException, Injectable } from '@nestjs/common';
import { registrarActividad } from '../auditoria/registrar-actividad.js';
import { ControlPlanService } from '../planes/control-plan.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { DATOS_MARCA } from './marcas.js';

// Los cambios van dentro de conCupo(), que los atiende de a uno por empresa, junto con
// el alta y la edición de productos.
@Injectable()
export class MarcasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly control: ControlPlanService,
  ) {}

  async listar(negocioId: string) {
    const marcas = await this.prisma.deEmpresa(negocioId).marca.findMany({
      orderBy: { nombre: 'asc' },
      // Activos e inactivos: los dos impiden eliminarla.
      select: { ...DATOS_MARCA, _count: { select: { productos: true } } },
    });
    return marcas.map(({ _count, ...marca }) => ({
      ...marca,
      productos: _count.productos,
    }));
  }

  editar(negocioId: string, actorId: string, id: string, nombre: string) {
    return this.control.conCupo(negocioId, [], async (tx) => {
      // Si no existe o es de otra empresa, responde "No encontrado".
      const antes = await tx.marca.findUniqueOrThrow({
        where: { id },
        select: DATOS_MARCA,
      });
      const otra = await tx.marca.findFirst({
        where: { nombre, id: { not: id } },
        select: { nombre: true },
      });
      if (otra) {
        throw new ConflictException(`Ya hay una marca "${otra.nombre}"`);
      }
      const despues = await tx.marca.update({
        where: { id },
        data: { nombre },
        select: DATOS_MARCA,
      });
      await registrarActividad(tx, negocioId, {
        accion: 'marca.editar',
        usuarioId: actorId,
        entidadId: id,
        entidad: antes.nombre,
        antes: { nombre: antes.nombre },
        despues: { nombre: despues.nombre },
      });
      return despues;
    });
  }

  async eliminar(negocioId: string, actorId: string, id: string) {
    await this.control.conCupo(negocioId, [], async (tx) => {
      const { nombre, _count } = await tx.marca.findUniqueOrThrow({
        where: { id },
        select: { nombre: true, _count: { select: { productos: true } } },
      });
      if (_count.productos) {
        const cuantos =
          _count.productos === 1
            ? '1 producto'
            : `${_count.productos} productos`;
        throw new ConflictException(
          `No se puede eliminar "${nombre}": tiene ${cuantos}. Primero cambiales la marca`,
        );
      }
      await tx.marca.delete({ where: { id } });
      await registrarActividad(tx, negocioId, {
        accion: 'marca.eliminar',
        usuarioId: actorId,
        entidadId: id,
        entidad: nombre,
        antes: { nombre },
      });
    });
  }
}
