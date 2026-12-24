import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { BajaPlanService } from '../../planes/baja-plan.service.js';
import { compararPlan, DATOS_EDITABLES } from '../../planes/cambios-plan.js';
import { type Caracteristica, PLAN_INICIAL } from '../../planes/catalogo.js';
import { FUNCIONES } from '../../planes/funciones.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { EditarPlanDto } from './dto/editar-plan.dto.js';

const DATOS_PLAN = {
  codigo: true,
  nombre: true,
  ...DATOS_EDITABLES,
  orden: true,
  activo: true,
  actualizadoEn: true,
} satisfies Prisma.PlanSelect;

const PARA_EDITAR = {
  id: true,
  nombre: true,
  ...DATOS_EDITABLES,
  actualizadoEn: true,
} satisfies Prisma.PlanSelect;

type PlanParaEditar = Prisma.PlanGetPayload<{ select: typeof PARA_EDITAR }>;

const EVENTOS_VISIBLES = 100;

// Las dadas de baja no se cuentan como afectadas: ya no usan el servicio.
const CON_SERVICIO = {
  negocio: { estado: { not: 'BAJA' } },
} satisfies Prisma.SuscripcionWhereInput;

const noEncontrado = () => new NotFoundException('Ese plan no existe');

const loCambioOtro = () =>
  new ConflictException(
    'Otra persona cambió este plan mientras lo editabas. Recargá la página para ver cómo quedó.',
  );

// Un límite baja si antes no había tope o era mayor.
const seReduce = (antes: number | null, despues: number | null) =>
  despues !== null && (antes === null || despues < antes);

// Precio, límites y funciones de cada plan (HU-01-45). Los límites y las funciones
// rigen en el siguiente pedido de cada empresa: el control de plan los lee cada vez.
// El precio de las empresas actuales está en su suscripción y cambia al renovar.
@Injectable()
export class PlanesPlataformaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bajas: BajaPlanService,
  ) {}

  async listar() {
    const [planes, ofrecidos, conServicio] = await Promise.all([
      this.prisma.plan.findMany({
        where: { eliminadoEn: null },
        orderBy: { orden: 'asc' },
        select: {
          id: true,
          ...DATOS_PLAN,
          _count: {
            select: {
              suscripciones: true,
              solicitudes: true,
              bajasProgramadas: true,
            },
          },
        },
      }),
      this.prisma.plan.count({ where: { activo: true } }),
      this.prisma.suscripcion.groupBy({
        by: ['planId'],
        where: CON_SERVICIO,
        _count: true,
      }),
    ]);
    const empresas = new Map(conServicio.map((f) => [f.planId, f._count]));
    return {
      planes: planes.map(({ id, _count, ...plan }) => {
        const ultimoOfrecido = plan.activo && ofrecidos === 1;
        return {
          ...plan,
          empresas: empresas.get(id) ?? 0,
          sePuedeDejarDeOfrecer: plan.activo && !ultimoOfrecido,
          sePuedeEliminar:
            plan.codigo !== PLAN_INICIAL &&
            !ultimoOfrecido &&
            Object.values(_count).every((cantidad) => cantidad === 0),
        };
      }),
      funciones: Object.entries(FUNCIONES).map(([codigo, nombre]) => ({
        codigo,
        nombre,
      })),
    };
  }

  // Los últimos cambios de todos los planes, también de los eliminados.
  async historial() {
    const eventos = await this.prisma.eventoPlan.findMany({
      orderBy: { creadoEn: 'desc' },
      take: EVENTOS_VISIBLES,
      select: {
        id: true,
        tipo: true,
        cambios: true,
        empresas: true,
        creadoEn: true,
        plan: { select: { codigo: true, nombre: true } },
        admin: { select: { nombre: true } },
      },
    });
    return eventos.map(({ admin, ...evento }) => ({
      ...evento,
      responsable: admin.nombre,
    }));
  }

  async vistaPrevia(codigo: string, dto: EditarPlanDto) {
    const plan = await this.buscar(this.prisma, codigo);
    const cambios = this.comparar(plan, dto);
    const [empresas, superan] = await Promise.all([
      this.contarEmpresas(this.prisma, plan.id),
      this.queSuperan(plan, dto),
    ]);
    return { cambios, empresas, superan };
  }

  async editar(codigo: string, adminId: string, dto: EditarPlanDto) {
    const { planId, sumaSucursales } = await this.prisma.$transaction(
      async (tx) => {
        const plan = await this.buscar(tx, codigo);
        const cambios = this.comparar(plan, dto);
        if (!cambios.length) {
          throw new BadRequestException('No hay cambios para guardar');
        }
        const { actualizadoEn, ...datos } = dto;
        // La condición evita pisar un cambio que entró en el medio.
        const { count } = await tx.plan.updateMany({
          where: { id: plan.id, actualizadoEn: new Date(actualizadoEn) },
          data: {
            ...datos,
            // Objetos simples: Prisma no acepta instancias del DTO en un Json.
            caracteristicas: dto.caracteristicas.map(({ titulo, valor }) => ({
              titulo,
              valor,
            })),
          },
        });
        if (!count) throw loCambioOtro();
        await tx.eventoPlan.create({
          data: {
            planId: plan.id,
            adminId,
            tipo: 'EDICION',
            cambios,
            empresas: await this.contarEmpresas(tx, plan.id),
          },
        });
        return {
          planId: plan.id,
          // Pasar del nuevo al anterior sería reducirlo: el límite subió.
          sumaSucursales: seReduce(dto.maxSucursales, plan.maxSucursales),
        };
      },
    );
    if (sumaSucursales) await this.bajas.recuperarSucursalesDelPlan(planId);
    return this.listar();
  }

  // Dejar de ofrecerlo no toca a las empresas que ya lo tienen, ni a las que ya lo
  // habían pedido.
  async cambiarOferta(codigo: string, adminId: string, activo: boolean) {
    await this.prisma.$transaction(async (tx) => {
      const ofrecidos = await this.bloquearOfrecidos(tx);
      const plan = await this.buscar(tx, codigo);
      if (!activo) this.exigirOtroOfrecido(ofrecidos, plan.id);
      const { count } = await tx.plan.updateMany({
        where: { id: plan.id, activo: !activo },
        data: { activo },
      });
      if (!count) {
        throw new ConflictException(
          activo
            ? `El plan ${plan.nombre} ya se ofrece`
            : `El plan ${plan.nombre} ya no se ofrece`,
        );
      }
      await this.registrar(
        tx,
        plan.id,
        adminId,
        activo ? 'VUELTA_OFERTA' : 'FIN_OFERTA',
      );
    });
    return this.listar();
  }

  async eliminar(codigo: string, adminId: string) {
    await this.prisma.$transaction(async (tx) => {
      const ofrecidos = await this.bloquearOfrecidos(tx);
      const plan = await this.buscar(tx, codigo);
      if (codigo === PLAN_INICIAL) {
        throw new ConflictException(
          `El plan ${plan.nombre} no se puede eliminar: es con el que empieza toda empresa nueva`,
        );
      }
      // Cuentan también las dadas de baja, que pueden volver, y las que lo pidieron.
      const enUso = await tx.suscripcion.count({
        where: {
          OR: [
            { planId: plan.id },
            { planSolicitadoId: plan.id },
            { planBajaId: plan.id },
          ],
        },
      });
      if (enUso) {
        throw new ConflictException(
          `El plan ${plan.nombre} no se puede eliminar: ${enUso === 1 ? 'hay 1 empresa que lo tiene o lo pidió' : `hay ${enUso} empresas que lo tienen o lo pidieron`}. Podés dejar de ofrecerlo.`,
        );
      }
      this.exigirOtroOfrecido(ofrecidos, plan.id);
      await tx.plan.update({
        where: { id: plan.id },
        data: { activo: false, eliminadoEn: new Date() },
      });
      // Quien lo eligió al registrarse y todavía no creó su empresa elige otro.
      await tx.usuario.updateMany({
        where: { planElegidoId: plan.id },
        data: { planElegidoId: null },
      });
      await this.registrar(tx, plan.id, adminId, 'ELIMINACION');
    });
    return this.listar();
  }

  private async buscar(db: Prisma.TransactionClient, codigo: string) {
    const plan = await db.plan.findFirst({
      where: { codigo, eliminadoEn: null },
      select: PARA_EDITAR,
    });
    if (!plan) throw noEncontrado();
    return plan;
  }

  private comparar(plan: PlanParaEditar, dto: EditarPlanDto) {
    if (plan.actualizadoEn.getTime() !== Date.parse(dto.actualizadoEn)) {
      throw loCambioOtro();
    }
    if (
      dto.maxUsuarios !== null &&
      dto.maxAdministradores !== null &&
      dto.maxAdministradores > dto.maxUsuarios
    ) {
      throw new BadRequestException(
        'El límite de administradores no puede superar al de usuarios',
      );
    }
    // Las filas son las mismas en todos los planes: solo cambia el valor.
    const filas = plan.caracteristicas as Caracteristica[];
    if (
      filas.length !== dto.caracteristicas.length ||
      filas.some(({ titulo }, i) => titulo !== dto.caracteristicas[i].titulo)
    ) {
      throw new BadRequestException(
        'Las filas de la comparación no coinciden con las del plan',
      );
    }
    return compararPlan(plan, dto);
  }

  private contarEmpresas(db: Prisma.TransactionClient, planId: string) {
    return db.suscripcion.count({ where: { planId, ...CON_SERVICIO } });
  }

  // Empresas que ya usan más de lo que permitiría cada límite que se reduce.
  private async queSuperan(plan: PlanParaEditar, dto: EditarPlanDto) {
    const { maxUsuarios, maxAdministradores, maxSucursales } = dto;
    const negocio = {
      estado: { not: 'BAJA' },
      suscripcion: { planId: plan.id },
    } satisfies Prisma.NegocioWhereInput;
    const usuariosPorEmpresa = async (
      maximo: number,
      where: Prisma.UsuarioWhereInput = {},
    ) =>
      (
        await this.prisma.usuario.groupBy({
          by: ['negocioId'],
          where: { ...where, activo: true, negocio },
          having: { negocioId: { _count: { gt: maximo } } },
        })
      ).length;

    const [usuarios, administradores, sucursales] = await Promise.all([
      seReduce(plan.maxUsuarios, maxUsuarios)
        ? usuariosPorEmpresa(maxUsuarios!)
        : 0,
      seReduce(plan.maxAdministradores, maxAdministradores)
        ? usuariosPorEmpresa(maxAdministradores!, {
            rol: { esAdministrador: true },
          })
        : 0,
      seReduce(plan.maxSucursales, maxSucursales)
        ? this.prisma.sucursal
            .groupBy({
              by: ['negocioId'],
              where: { activa: true, soloConsulta: false, negocio },
              having: { negocioId: { _count: { gt: maxSucursales! } } },
            })
            .then((filas) => filas.length)
        : 0,
    ]);
    return { usuarios, administradores, sucursales };
  }

  // Bloquea los planes ofrecidos: si dos personas dejan de ofrecer planes distintos
  // a la vez, la segunda espera y ve lo que hizo la primera.
  private bloquearOfrecidos(tx: Prisma.TransactionClient) {
    return tx.$queryRaw<
      { id: string }[]
    >`SELECT id FROM planes WHERE activo = true FOR UPDATE`;
  }

  private exigirOtroOfrecido(ofrecidos: { id: string }[], planId: string) {
    if (ofrecidos.length === 1 && ofrecidos[0].id === planId) {
      throw new ConflictException(
        'Es el único plan que se ofrece: sin otro, nadie podría crear una empresa',
      );
    }
  }

  private async registrar(
    tx: Prisma.TransactionClient,
    planId: string,
    adminId: string,
    tipo: 'FIN_OFERTA' | 'VUELTA_OFERTA' | 'ELIMINACION',
  ) {
    await tx.eventoPlan.create({
      data: {
        planId,
        adminId,
        tipo,
        cambios: [],
        empresas: await this.contarEmpresas(tx, planId),
      },
    });
  }
}
