import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { prepararRolesDeSistema } from '../permisos/roles-de-sistema.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CrearEmpresaDto } from './dto/crear-empresa.dto.js';

// Toda empresa arranca con este plan. Uno superior queda solicitado hasta que
// StockAI lo active (HU-01-36).
const PLAN_INICIAL = 'BASICO';
const NOMBRE_SUCURSAL_PRINCIPAL = 'Casa central';

const RESUMEN_PLAN = { codigo: true, nombre: true } satisfies Prisma.PlanSelect;

const DATOS_EMPRESA = {
  id: true,
  nombre: true,
  suscripcion: {
    select: {
      estado: true,
      plan: { select: RESUMEN_PLAN },
      planSolicitado: { select: RESUMEN_PLAN },
    },
  },
} satisfies Prisma.NegocioSelect;

const yaTieneEmpresa = () =>
  new ConflictException('Ya pertenecés a una empresa: no podés crear otra');

@Injectable()
export class EmpresasService {
  constructor(private readonly prisma: PrismaService) {}

  async crear(usuarioId: string, { nombre, plan }: CrearEmpresaDto) {
    const usuario = await this.prisma.usuario.findUniqueOrThrow({
      where: { id: usuarioId },
      select: { negocioId: true },
    });
    if (usuario.negocioId) throw yaTieneEmpresa();

    const [elegido, inicial] = await Promise.all([
      this.prisma.plan.findFirst({ where: { codigo: plan, activo: true } }),
      this.prisma.plan.findUniqueOrThrow({ where: { codigo: PLAN_INICIAL } }),
    ]);
    if (!elegido) {
      // Mismo mensaje que el registro.
      throw new BadRequestException('Ese plan no existe');
    }
    const solicitaSuperior = elegido.id !== inicial.id;

    // Todo o nada: si algo falla, no queda una empresa a medio crear.
    return this.prisma.$transaction(async (tx) => {
      const negocio = await tx.negocio.create({
        data: {
          nombre,
          sucursales: {
            create: { nombre: NOMBRE_SUCURSAL_PRINCIPAL, esPrincipal: true },
          },
          suscripcion: {
            create: {
              planId: inicial.id,
              planSolicitadoId: solicitaSuperior ? elegido.id : null,
              solicitadoEn: solicitaSuperior ? new Date() : null,
            },
          },
        },
        select: {
          id: true,
          sucursales: { select: { id: true } },
        },
      });
      // Dueño, Administrador, Encargado y Empleado (HU-01-07).
      const roles = await prepararRolesDeSistema(tx, negocio.id);

      // La condición negocioId: null se vuelve a evaluar dentro de la
      // transacción: si llegan dos pedidos a la vez, el segundo no encuentra la
      // fila y se deshace todo lo que creó.
      const { count } = await tx.usuario.updateMany({
        where: { id: usuarioId, negocioId: null },
        data: { negocioId: negocio.id, rolId: roles.DUENO },
      });
      if (count === 0) throw yaTieneEmpresa();

      await tx.usuarioSucursal.create({
        data: {
          usuarioId,
          sucursalId: negocio.sucursales[0].id,
          negocioId: negocio.id,
        },
      });

      return tx.negocio.findUniqueOrThrow({
        where: { id: negocio.id },
        select: DATOS_EMPRESA,
      });
    });
  }

  // La empresa del usuario, o null si todavía no tiene.
  async actual(negocioId: string | null) {
    if (!negocioId) return { empresa: null };
    const empresa = await this.prisma.negocio.findUnique({
      where: { id: negocioId },
      select: DATOS_EMPRESA,
    });
    return { empresa };
  }
}
