import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

// Lo que se muestra en la comparación pública. Los límites internos (maxUsuarios,
// etc.) no hacen falta: ya se describen en usuariosDescripcion y las características.
const DATOS_PUBLICOS = {
  codigo: true,
  nombre: true,
  descripcion: true,
  precioMensual: true,
  usuariosDescripcion: true,
  caracteristicas: true,
  // Para saber cuál es superior al de la empresa, aunque el suyo ya no se ofrezca.
  orden: true,
} satisfies Prisma.PlanSelect;

const RESUMEN = { codigo: true, nombre: true } satisfies Prisma.PlanSelect;

@Injectable()
export class PlanesService {
  constructor(private readonly prisma: PrismaService) {}

  listar() {
    return this.prisma.plan.findMany({
      where: { activo: true },
      orderBy: { orden: 'asc' },
      select: DATOS_PUBLICOS,
    });
  }

  // Lo usa también el registro.
  async idPorCodigo(codigo: string) {
    const plan = await this.prisma.plan.findFirst({
      where: { codigo, activo: true },
      select: { id: true },
    });
    if (!plan) throw new BadRequestException('Ese plan no existe');
    return plan.id;
  }

  async elegido(usuarioId: string) {
    const { planElegido } = await this.prisma.usuario.findUniqueOrThrow({
      where: { id: usuarioId },
      select: { planElegido: { select: RESUMEN } },
    });
    return { plan: planElegido };
  }

  async elegir(usuarioId: string, codigo: string) {
    const planElegidoId = await this.idPorCodigo(codigo);
    // Solo antes de tener empresa: después, el plan es de la empresa y se
    // cambia con HU-01-41 y HU-01-42.
    const { count } = await this.prisma.usuario.updateMany({
      where: { id: usuarioId, negocioId: null },
      data: { planElegidoId },
    });
    if (count === 0) {
      throw new ConflictException(
        'Tu empresa ya tiene un plan. Para cambiarlo, andá a "Mi plan".',
      );
    }
    return this.elegido(usuarioId);
  }
}
