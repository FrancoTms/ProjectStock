import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CorreoService } from '../correo/correo.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ControlPlanService } from './control-plan.service.js';
import { vencimientoDe } from './vencimiento.js';

const PLAN = {
  codigo: true,
  nombre: true,
  precioMensual: true,
  orden: true,
} satisfies Prisma.PlanSelect;

// "Mi plan" del dueño (HU-01-40) y el pedido de un plan superior (HU-01-41).
// El pedido lo activa StockAI desde su panel (HU-01-36).
@Injectable()
export class MiPlanService {
  private readonly logger = new Logger(MiPlanService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly control: ControlPlanService,
    private readonly correo: CorreoService,
    private readonly config: ConfigService,
  ) {}

  async ver(negocioId: string) {
    const [suscripcion, uso] = await Promise.all([
      this.prisma.suscripcion.findUniqueOrThrow({
        where: { negocioId },
        select: {
          estado: true,
          iniciaEn: true,
          venceEn: true,
          // Lo que paga hoy. El de plan.precioMensual le toca al renovar (HU-01-45).
          precioMensual: true,
          solicitadoEn: true,
          plan: { select: PLAN },
          planSolicitado: { select: PLAN },
          planBaja: { select: PLAN },
          bajaAplicaEn: true,
          bajaConservaUsuarios: true,
          negocio: { select: { zonaHoraria: true } },
        },
      }),
      this.control.uso(negocioId),
    ]);
    const {
      planSolicitado,
      solicitadoEn,
      planBaja,
      bajaAplicaEn,
      bajaConservaUsuarios,
      negocio,
      ...datos
    } = suscripcion;
    const vencimiento = vencimientoDe(datos.venceEn, negocio.zonaHoraria);
    return {
      ...datos,
      estado: vencimiento.situacion === 'VENCIDO' ? 'VENCIDA' : datos.estado,
      vencimiento,
      solicitud: planSolicitado ? { plan: planSolicitado, solicitadoEn } : null,
      // Baja a un plan inferior pendiente de aplicarse (HU-01-42).
      baja: planBaja
        ? {
            plan: planBaja,
            aplicaEn: bajaAplicaEn,
            cuentasQueSeConservan: ((bajaConservaUsuarios ?? []) as string[])
              .length,
          }
        : null,
      uso,
    };
  }

  async solicitar(negocioId: string, codigo: string) {
    const [plan, suscripcion] = await Promise.all([
      this.prisma.plan.findFirst({
        where: { codigo, activo: true },
        select: { id: true, ...PLAN },
      }),
      this.prisma.suscripcion.findUniqueOrThrow({
        where: { negocioId },
        select: {
          planSolicitadoId: true,
          plan: { select: PLAN },
        },
      }),
    ]);
    if (!plan) throw new BadRequestException('Ese plan no existe');
    if (plan.orden === suscripcion.plan.orden) {
      throw new ConflictException(`Tu empresa ya tiene el plan ${plan.nombre}`);
    }
    if (plan.orden < suscripcion.plan.orden) {
      // Bajar de plan tiene sus propias reglas (HU-01-42).
      throw new BadRequestException(
        'Para bajar de plan usá la opción "Bajar de plan": se aplica al terminar el período.',
      );
    }
    if (suscripcion.planSolicitadoId === plan.id) {
      throw new ConflictException(
        `Ya pediste el plan ${plan.nombre}. StockAI lo va a activar a la brevedad.`,
      );
    }
    // Si había otro pedido pendiente, este lo reemplaza. También deja sin
    // efecto una baja programada.
    await this.prisma.suscripcion.update({
      where: { negocioId },
      data: {
        planSolicitadoId: plan.id,
        solicitadoEn: new Date(),
        planBajaId: null,
        bajaAplicaEn: null,
        bajaConservaUsuarios: Prisma.DbNull,
        bajaConservaSucursales: Prisma.DbNull,
      },
    });
    await this.avisarAStockAI(negocioId, suscripcion.plan.nombre, plan.nombre);
    return this.ver(negocioId);
  }

  async cancelar(negocioId: string) {
    const { count } = await this.prisma.suscripcion.updateMany({
      where: { negocioId, planSolicitadoId: { not: null } },
      data: { planSolicitadoId: null, solicitadoEn: null },
    });
    if (!count) {
      throw new ConflictException('No tenés ningún pedido de cambio de plan');
    }
    return this.ver(negocioId);
  }

  // Correo al equipo de StockAI. Si falla, el pedido igual queda registrado y
  // se ve en el panel.
  private async avisarAStockAI(
    negocioId: string,
    actual: string,
    nuevo: string,
  ) {
    try {
      const [empresa, admins] = await Promise.all([
        this.prisma.negocio.findUniqueOrThrow({
          where: { id: negocioId },
          select: { nombre: true },
        }),
        this.prisma.adminPlataforma.findMany({
          where: { activo: true },
          select: { email: true },
        }),
      ]);
      const web = this.config.get<string>('WEB_URL') ?? 'http://localhost:5173';
      await Promise.all(
        admins.map(({ email }) =>
          this.correo.enviar({
            para: email,
            asunto: `${empresa.nombre} pidió el plan ${nuevo}`,
            texto: [
              `${empresa.nombre} pidió pasar del plan ${actual} al plan ${nuevo}.`,
              `Para activarlo, entrá al panel de StockAI:\n${web}/plataforma/empresas/${negocioId}`,
            ].join('\n\n'),
          }),
        ),
      );
    } catch (error) {
      this.logger.error('No se pudo avisar el pedido de plan', error);
    }
  }
}
