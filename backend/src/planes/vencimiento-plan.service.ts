import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { publicarAviso } from '../avisos/publicar-aviso.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  diasParaVencer,
  DIAS_DE_AVISO,
  DIAS_DE_GRACIA,
  finDelDia,
  fechaLocal,
  sumarDias,
} from './vencimiento.js';

const INTERVALO = 15 * 60_000;
// Hora local de la empresa desde la que se avisa: nadie recibe un correo de
// madrugada.
const HORA_DE_AVISO = 9;

// Cada etapa se avisa una sola vez por período.
type Etapa = 'SEMANA' | 'DIA' | 'GRACIA' | 'CONSULTA';

const POR_REVISAR = {
  negocioId: true,
  venceEn: true,
  avisoVencimiento: true,
  plan: { select: { nombre: true } },
  negocio: { select: { zonaHoraria: true } },
} satisfies Prisma.SuscripcionSelect;

type PorRevisar = Prisma.SuscripcionGetPayload<{ select: typeof POR_REVISAR }>;

const horaLocal = (momento: Date, zonaHoraria: string) =>
  Number(
    new Intl.DateTimeFormat('en-US', {
      timeZone: zonaHoraria,
      hour: 'numeric',
      hourCycle: 'h23',
    }).format(momento),
  );

function etapaDe(dias: number): Etapa | null {
  if (dias > DIAS_DE_AVISO) return null;
  if (dias > 1) return 'SEMANA';
  if (dias >= 0) return 'DIA';
  return -dias <= DIAS_DE_GRACIA ? 'GRACIA' : 'CONSULTA';
}

// Avisa al Dueño antes de que venza el plan, cuando vence y cuando termina la
// gracia (HU-01-43). Solo avisa: el modo consulta lo aplica EmpresaGuard con la
// fecha, aunque esta tarea no haya corrido.
@Injectable()
export class VencimientoPlanService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(VencimientoPlanService.name);
  private temporizador?: ReturnType<typeof setInterval>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  onModuleInit() {
    // En los tests se llama a avisar() a mano.
    if (this.config.get<string>('NODE_ENV') === 'test') return;
    const revisar = () =>
      this.avisar().catch((error: unknown) =>
        this.logger.error('No se pudieron avisar los vencimientos', error),
      );
    void revisar();
    this.temporizador = setInterval(revisar, INTERVALO);
    this.temporizador.unref();
  }

  onModuleDestroy() {
    clearInterval(this.temporizador);
  }

  // `filtro` acota a qué empresas, para los tests.
  async avisar(ahora = new Date(), filtro: Prisma.SuscripcionWhereInput = {}) {
    // Un día de más por las zonas horarias: después decide etapaDe().
    const limite = new Date(ahora.getTime() + (DIAS_DE_AVISO + 1) * 86_400_000);
    const suscripciones = await this.prisma.suscripcion.findMany({
      where: {
        AND: [
          filtro,
          { venceEn: { lte: limite }, negocio: { estado: 'ACTIVO' } },
          // La última etapa ya avisada: no queda nada por decir.
          {
            OR: [
              { avisoVencimiento: null },
              { avisoVencimiento: { not: 'CONSULTA' satisfies Etapa } },
            ],
          },
        ],
      },
      select: POR_REVISAR,
    });
    for (const suscripcion of suscripciones) {
      try {
        await this.revisar(suscripcion, ahora);
      } catch (error) {
        // Que una empresa falle no deja sin aviso a las demás.
        this.logger.error(
          `No se pudo avisar el vencimiento a la empresa ${suscripcion.negocioId}`,
          error,
        );
      }
    }
  }

  private async revisar(suscripcion: PorRevisar, ahora: Date) {
    const { negocioId, venceEn, avisoVencimiento, plan, negocio } = suscripcion;
    const { zonaHoraria } = negocio;
    if (!venceEn || horaLocal(ahora, zonaHoraria) < HORA_DE_AVISO) return;
    const dias = diasParaVencer(venceEn, zonaHoraria, ahora);
    const etapa = etapaDe(dias);
    if (!etapa || etapa === avisoVencimiento) return;

    await this.prisma.$transaction(async (tx) => {
      // La condición evita avisar dos veces si hay más de un servidor, o avisar
      // un vencimiento que se acaba de renovar.
      const { count } = await tx.suscripcion.updateMany({
        where: { negocioId, venceEn, avisoVencimiento },
        data: { avisoVencimiento: etapa },
      });
      if (!count) return;
      await publicarAviso(tx, negocioId, {
        tipo: 'PLAN_VENCIMIENTO',
        ...this.redactar(etapa, plan.nombre, dias, venceEn, zonaHoraria),
      });
    });
  }

  private redactar(
    etapa: Etapa,
    plan: string,
    dias: number,
    venceEn: Date,
    zonaHoraria: string,
  ) {
    const fecha = (momento: Date) =>
      new Intl.DateTimeFormat('es-AR', {
        dateStyle: 'short',
        timeZone: zonaHoraria,
      }).format(momento);
    const graciaHasta = finDelDia(
      sumarDias(fechaLocal(venceEn, zonaHoraria), DIAS_DE_GRACIA),
      zonaHoraria,
    );
    const renovar = 'Para renovarlo, comunicate con StockAI.';
    switch (etapa) {
      case 'SEMANA':
      case 'DIA': {
        const cuando =
          dias === 0 ? 'hoy' : dias === 1 ? 'mañana' : `en ${dias} días`;
        return {
          titulo: `Tu plan ${plan} vence ${cuando}`,
          mensaje: `Vence el ${fecha(venceEn)}. ${renovar}`,
        };
      }
      case 'GRACIA':
        return {
          titulo: `Venció tu plan ${plan}`,
          mensaje: `Seguís con el servicio completo hasta el ${fecha(graciaHasta)}. Después, tu empresa queda en modo consulta. ${renovar}`,
        };
      case 'CONSULTA':
        return {
          titulo: 'Tu empresa quedó en modo consulta',
          mensaje: `El plan ${plan} venció el ${fecha(venceEn)}. Podés ver tu información, pero no registrar operaciones. No se borró ningún dato. ${renovar}`,
        };
    }
  }
}
