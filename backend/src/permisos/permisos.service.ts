import {
  ForbiddenException,
  Injectable,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { ControlPlanService } from '../planes/control-plan.service.js';
import type { Funcion } from '../planes/funciones.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  PERMISOS,
  ROLES_DE_SISTEMA,
  TODOS_LOS_PERMISOS,
  type CodigoPermiso,
} from './catalogo.js';
import { cargarPermisos, prepararRolesDeSistema } from './roles-de-sistema.js';

const descripcion = new Map<string, string>(
  PERMISOS.map((p) => [p.codigo, p.descripcion]),
);

@Injectable()
export class PermisosService implements OnModuleInit {
  private readonly logger = new Logger(PermisosService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly controlPlan: ControlPlanService,
  ) {}

  // Al arrancar: el catálogo de la base queda igual al del código, y las empresas
  // creadas antes de HU-01-07 reciben los roles de sistema que les falten.
  async onModuleInit() {
    await cargarPermisos(this.prisma);
    const claves = ROLES_DE_SISTEMA.map((r) => r.clave);
    const negocios = await this.prisma.negocio.findMany({
      where: {
        NOT: { AND: claves.map((clave) => ({ roles: { some: { clave } } })) },
      },
      select: { id: true },
    });
    for (const { id } of negocios) {
      try {
        await this.prisma.$transaction((tx) => prepararRolesDeSistema(tx, id));
      } catch (error) {
        // P2002: otro proceso que arrancó a la vez ya los creó.
        // P2003: la empresa se borró mientras tanto.
        const esperable =
          error instanceof Prisma.PrismaClientKnownRequestError &&
          ['P2002', 'P2003'].includes(error.code);
        if (!esperable) throw error;
      }
    }
    if (negocios.length) {
      this.logger.log(
        `Roles de sistema agregados a ${negocios.length} empresas`,
      );
    }
  }

  // Se lee en cada pedido: un cambio de rol o de permisos rige de inmediato.
  async delUsuario(usuarioId: string) {
    const { rol } = await this.prisma.usuario.findUniqueOrThrow({
      where: { id: usuarioId },
      select: {
        rol: {
          select: {
            id: true,
            nombre: true,
            clave: true,
            esAdministrador: true,
            permisos: { select: { permiso: { select: { codigo: true } } } },
          },
        },
      },
    });
    if (!rol) return { rol: null, permisos: [] as CodigoPermiso[] };

    const permisos =
      rol.clave === 'DUENO'
        ? TODOS_LOS_PERMISOS
        : rol.permisos
            .map((rp) => rp.permiso.codigo as CodigoPermiso)
            .filter((codigo) => TODOS_LOS_PERMISOS.includes(codigo));
    return {
      rol: {
        id: rol.id,
        nombre: rol.nombre,
        clave: rol.clave,
        esAdministrador: rol.esAdministrador,
      },
      permisos,
    };
  }

  // Lo que necesita el menú (HU-01-25): permisos del rol y funciones del plan.
  // Igual cada pedido vuelve a controlar las dos cosas.
  async mios(usuarioId: string, negocioId: string | null) {
    const [delUsuario, plan] = await Promise.all([
      this.delUsuario(usuarioId),
      negocioId ? this.planDe(negocioId) : null,
    ]);
    return { ...delUsuario, plan };
  }

  private async planDe(negocioId: string) {
    try {
      const plan = await this.controlPlan.planActual(negocioId);
      return {
        codigo: plan.codigo,
        nombre: plan.nombre,
        funciones: plan.funciones as Funcion[],
      };
    } catch (error) {
      // Una empresa sin plan asignado: el menú muestra todo con candado.
      if (error instanceof ForbiddenException) return null;
      throw error;
    }
  }

  async exigir(usuarioId: string, requeridos: CodigoPermiso[]) {
    const { permisos } = await this.delUsuario(usuarioId);
    const falta = requeridos.find((p) => !permisos.includes(p));
    if (!falta) return;
    throw new ForbiddenException({
      statusCode: 403,
      error: 'Forbidden',
      codigo: 'SIN_PERMISO',
      message: `No tenés permiso para esta acción (${descripcion.get(falta)?.toLowerCase()}). Pedíselo a un administrador.`,
      permiso: falta,
    });
  }

  // Quien administra usuarios, invitaciones o roles no puede darle a otro, ni
  // manejar, un rol con más permisos que el suyo.
  async exigirRolNoSuperior(
    negocioId: string,
    actorId: string,
    rolId: string,
    mensaje: string,
  ) {
    const [{ permisos: propios }, delRol] = await Promise.all([
      this.delUsuario(actorId),
      this.prisma.deEmpresa(negocioId).rolPermiso.findMany({
        where: { rolId },
        select: { permiso: { select: { codigo: true } } },
      }),
    ]);
    const codigos: string[] = propios;
    if (delRol.every(({ permiso }) => codigos.includes(permiso.codigo))) return;
    throw new ForbiddenException(mensaje);
  }

  catalogo() {
    return PERMISOS;
  }
}
