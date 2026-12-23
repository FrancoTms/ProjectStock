import { Injectable } from '@nestjs/common';
import { ControlPlanService } from '../planes/control-plan.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ROLES_DE_SISTEMA, TODOS_LOS_PERMISOS } from './catalogo.js';

const funcionDe = new Map(ROLES_DE_SISTEMA.map((r) => [r.clave, r.funcion]));

@Injectable()
export class RolesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly control: ControlPlanService,
  ) {}

  // Roles de la empresa con sus permisos y si el plan deja asignarlos.
  async listar(negocioId: string) {
    const [plan, roles] = await Promise.all([
      this.control.planActual(negocioId),
      this.prisma.deEmpresa(negocioId).rol.findMany({
        orderBy: [{ esSistema: 'desc' }, { creadoEn: 'asc' }],
        select: {
          id: true,
          clave: true,
          nombre: true,
          descripcion: true,
          esSistema: true,
          esAdministrador: true,
          permisos: { select: { permiso: { select: { codigo: true } } } },
          _count: { select: { usuarios: { where: { activo: true } } } },
        },
      }),
    ]);
    const funciones = plan.funciones as string[];
    const variosUsuarios = plan.maxUsuarios === null || plan.maxUsuarios > 1;
    const variosAdministradores =
      plan.maxAdministradores === null || plan.maxAdministradores > 1;

    return roles.map(({ permisos, _count, ...rol }) => {
      const funcion = rol.clave
        ? funcionDe.get(rol.clave as never)
        : 'ROLES_PERSONALIZADOS';
      const disponible =
        rol.clave !== 'DUENO' &&
        variosUsuarios &&
        (!rol.esAdministrador || variosAdministradores) &&
        (!funcion || funciones.includes(funcion));
      return {
        ...rol,
        permisos:
          rol.clave === 'DUENO'
            ? TODOS_LOS_PERMISOS
            : permisos.map((rp) => rp.permiso.codigo),
        usuarios: _count.usuarios,
        disponible,
      };
    });
  }
}
