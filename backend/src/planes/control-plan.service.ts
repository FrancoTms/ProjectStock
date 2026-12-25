import { ForbiddenException, Injectable } from '@nestjs/common';
import { sinEmpresa } from '../auth/empresa.guard.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { FUNCIONES, type Funcion } from './funciones.js';

const DATOS_PLAN = {
  codigo: true,
  nombre: true,
  orden: true,
  maxUsuarios: true,
  maxAdministradores: true,
  maxSucursales: true,
  funciones: true,
} satisfies Prisma.PlanSelect;

type DatosPlan = Prisma.PlanGetPayload<{ select: typeof DATOS_PLAN }>;

// Lo desactivado no ocupa lugar: al reactivarlo hay que volver a pedir cupo.
const RECURSOS = {
  usuarios: {
    limite: 'maxUsuarios',
    singular: 'usuario',
    plural: 'usuarios',
    contar: (tx: Prisma.TransactionClient, negocioId: string) =>
      tx.usuario.count({ where: { negocioId, activo: true } }),
  },
  administradores: {
    limite: 'maxAdministradores',
    singular: 'administrador',
    plural: 'administradores',
    contar: (tx: Prisma.TransactionClient, negocioId: string) =>
      tx.usuario.count({
        where: { negocioId, activo: true, rol: { esAdministrador: true } },
      }),
  },
  sucursales: {
    limite: 'maxSucursales',
    singular: 'sucursal',
    plural: 'sucursales',
    contar: (tx: Prisma.TransactionClient, negocioId: string) =>
      // Las que quedaron solo para consulta tras una baja no ocupan lugar.
      tx.sucursal.count({
        where: { negocioId, activa: true, soloConsulta: false },
      }),
  },
} as const;

export type Recurso = keyof typeof RECURSOS;

const incluye = (plan: DatosPlan, funcion: Funcion) =>
  (plan.funciones as string[]).includes(funcion);

const resumen = (plan: DatosPlan | undefined) =>
  plan ? { codigo: plan.codigo, nombre: plan.nombre } : null;

// Además del mensaje, van los datos para que la pantalla ofrezca mejorar el plan.
const rechazo = (codigo: string, message: string, datos: object = {}) =>
  new ForbiddenException({
    statusCode: 403,
    error: 'Forbidden',
    codigo,
    message,
    ...datos,
  });

// Único control de lo que permite el plan de cada empresa. No reemplaza al
// permiso del rol: para operar hacen falta los dos.
@Injectable()
export class ControlPlanService {
  constructor(private readonly prisma: PrismaService) {}

  // Para mostrar qué está disponible sin rechazar el pedido.
  // Dentro de conCupo() hay que pasarle el `tx`.
  async incluyeFuncion(
    negocioId: string | null,
    funcion: Funcion,
    db: Prisma.TransactionClient = this.prisma,
  ) {
    return incluye(await this.planVigente(db, negocioId), funcion);
  }

  // Plan vigente con sus límites, para mostrar lo disponible.
  planActual(negocioId: string | null) {
    return this.planVigente(this.prisma, negocioId);
  }

  // Cuánto usa la empresa de cada límite del plan (HU-01-40). maximo null = sin límite.
  async uso(negocioId: string) {
    const plan = await this.planVigente(this.prisma, negocioId);
    const entradas = await Promise.all(
      (Object.keys(RECURSOS) as Recurso[]).map(async (recurso) => {
        const { limite, contar } = RECURSOS[recurso];
        const usados = await contar(this.prisma, negocioId);
        return [recurso, { usados, maximo: plan[limite] }] as const;
      }),
    );
    return Object.fromEntries(entradas) as Record<
      Recurso,
      { usados: number; maximo: number | null }
    >;
  }

  // En los controladores conviene usar @RequiereFuncion().
  async exigirFuncion(negocioId: string | null, funcion: Funcion) {
    const plan = await this.planVigente(this.prisma, negocioId);
    if (incluye(plan, funcion)) return;

    const planes = await this.planesOfrecidos(this.prisma);
    const requerido = planes.find((otro) => incluye(otro, funcion));
    throw rechazo(
      'FUNCION_NO_INCLUIDA',
      `Tu plan ${plan.nombre} no incluye ${FUNCIONES[funcion]}. ` +
        (requerido
          ? `Disponible desde el plan ${requerido.nombre}.`
          : 'Por ahora no está disponible en ningún plan.'),
      {
        funcion,
        planActual: resumen(plan),
        planRequerido: resumen(requerido),
      },
    );
  }

  // Ejecuta `operacion` solo si queda lugar para uno más de cada recurso. Usarlo
  // para crear, reactivar o pasar a administrador; un administrador nuevo ocupa
  // dos cupos: ['usuarios', 'administradores'].
  // La operación tiene que usar el `tx` que recibe.
  // El `tx` está limitado a la empresa, igual que deEmpresa().
  async conCupo<T>(
    negocioId: string | null,
    recursos: Recurso[],
    operacion: (tx: Prisma.TransactionClient) => Promise<T>,
    // Cuánto puede tardar, en milisegundos. Sin valor, lo de siempre: 5 segundos.
    timeout?: number,
  ) {
    if (!negocioId) throw sinEmpresa();
    return this.prisma.deEmpresa(negocioId).$transaction(
      async (tx) => {
        // Bloquea la suscripción: si llegan dos altas a la vez, la segunda espera y
        // cuenta lo que creó la primera. Tiene que ser la primera consulta de la
        // transacción, porque la primera lectura común fija lo que ven las demás.
        await tx.$queryRaw`SELECT id FROM suscripciones WHERE negocio_id = ${negocioId} FOR UPDATE`;
        const plan = await this.planVigente(tx, negocioId);
        for (const recurso of recursos) {
          await this.exigirCupo(tx, negocioId, plan, recurso);
        }
        return operacion(tx);
      },
      { timeout },
    );
  }

  private async exigirCupo(
    tx: Prisma.TransactionClient,
    negocioId: string,
    plan: DatosPlan,
    recurso: Recurso,
  ) {
    const { limite: campo, singular, plural, contar } = RECURSOS[recurso];
    const limite = plan[campo];
    if (limite === null) return;
    const usados = await contar(tx, negocioId);
    if (usados < limite) return;

    const planes = await this.planesOfrecidos(tx);
    const requerido = planes.find((otro) => {
      const maximo = otro[campo];
      return otro.orden > plan.orden && (maximo === null || maximo > usados);
    });
    throw rechazo(
      'LIMITE_ALCANZADO',
      `Tu plan ${plan.nombre} permite hasta ${limite} ${limite === 1 ? singular : plural} y ya llegaste al límite.` +
        (requerido ? ` Para sumar más, pasá al plan ${requerido.nombre}.` : ''),
      {
        recurso,
        limite,
        usados,
        planActual: resumen(plan),
        planRequerido: resumen(requerido),
      },
    );
  }

  // Se lee en cada control: un cambio de plan rige de inmediato.
  private async planVigente(
    db: Prisma.TransactionClient,
    negocioId: string | null,
  ) {
    if (!negocioId) throw sinEmpresa();
    const suscripcion = await db.suscripcion.findUnique({
      where: { negocioId },
      select: { plan: { select: DATOS_PLAN } },
    });
    if (!suscripcion) {
      throw rechazo('SIN_PLAN', 'Tu empresa no tiene un plan asignado');
    }
    return suscripcion.plan;
  }

  private planesOfrecidos(db: Prisma.TransactionClient) {
    return db.plan.findMany({
      where: { activo: true },
      orderBy: { orden: 'asc' },
      select: DATOS_PLAN,
    });
  }
}
