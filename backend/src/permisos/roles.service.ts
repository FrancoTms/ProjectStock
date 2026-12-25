import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  bloquearFila,
  registrarActividad,
} from '../auditoria/registrar-actividad.js';
import { Prisma } from '../generated/prisma/client.js';
import { ControlPlanService } from '../planes/control-plan.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  PERMISOS,
  permisoIncompleto,
  ROLES_DE_SISTEMA,
  TODOS_LOS_PERMISOS,
  type CodigoPermiso,
} from './catalogo.js';
import { CrearRolDto, EditarRolDto } from './dto/rol.dto.js';
import { PermisosService } from './permisos.service.js';

const funcionDe = new Map(ROLES_DE_SISTEMA.map((r) => [r.clave, r.funcion]));

const descripcionDe = (codigo: CodigoPermiso) =>
  PERMISOS.find((p) => p.codigo === codigo)!.descripcion;

const codigoDe = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError ? error.code : null;

// El índice único (negocio, nombre) no distingue mayúsculas ni acentos.
const siNombreRepetido = (error: unknown): never => {
  if (codigoDe(error) === 'P2002') {
    throw new ConflictException({
      statusCode: 409,
      error: 'Conflict',
      codigo: 'NOMBRE_REPETIDO',
      message: 'Ya hay un rol con ese nombre en tu empresa',
    });
  }
  throw error;
};

const enUso = (message: string) =>
  new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    codigo: 'ROL_EN_USO',
    message,
  });

const cantidad = (n: number, singular: string, plural: string) =>
  `${n} ${n === 1 ? singular : plural}`;

@Injectable()
export class RolesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly control: ControlPlanService,
    private readonly permisos: PermisosService,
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

  // Un rol propio nunca es de administrador: trabaja en las sucursales que se le
  // asignen, aunque tenga permisos de administración.
  async crear(
    negocioId: string,
    actorId: string,
    { nombre, descripcion, permisos }: CrearRolDto,
  ) {
    this.exigirCompletos(permisos);
    await this.exigirPropios(actorId, permisos);
    const id = await this.prisma
      .deEmpresa(negocioId)
      .$transaction(async (tx) => {
        const rol = await tx.rol
          .create({
            data: { negocioId, nombre, descripcion },
            select: { id: true },
          })
          .catch(siNombreRepetido);
        await this.guardarPermisos(tx, negocioId, rol.id, permisos);
        await registrarActividad(tx, negocioId, {
          accion: 'rol.crear',
          usuarioId: actorId,
          entidadId: rol.id,
          entidad: nombre,
          despues: await this.paraRegistro(tx, rol.id),
        });
        return rol.id;
      });
    return this.detalle(negocioId, id);
  }

  // Rige desde el próximo pedido de quienes tengan el rol.
  async editar(
    negocioId: string,
    actorId: string,
    id: string,
    { nombre, descripcion, permisos }: EditarRolDto,
  ) {
    const rol = await this.buscar(negocioId, id);
    if (rol.clave === 'DUENO') {
      throw new ConflictException(
        'El rol Dueño conserva siempre todos los permisos: no se puede modificar',
      );
    }
    if (rol.esSistema && (nombre !== undefined || descripcion !== undefined)) {
      throw new ConflictException(
        'De los roles de sistema solo se pueden cambiar los permisos',
      );
    }
    // En Intermedio se eligen los permisos de la cuenta de empleado; los demás
    // roles se configuran desde Completo.
    await this.control.exigirFuncion(
      negocioId,
      rol.clave === 'EMPLEADO' ? 'PERMISOS_EMPLEADO' : 'ROLES_PERSONALIZADOS',
    );
    await this.exigirGestionable(negocioId, actorId, id);
    if (permisos) {
      this.exigirCompletos(permisos);
      await this.exigirPropios(actorId, permisos);
    }

    await this.prisma.deEmpresa(negocioId).$transaction(async (tx) => {
      // Con la fila bloqueada, dos ediciones a la vez no mezclan sus permisos.
      await bloquearFila(tx, 'roles', negocioId, id);
      const antes = await this.paraRegistro(tx, id);
      await tx.rol
        .update({
          where: { id },
          data: { nombre, descripcion, actualizadoEn: new Date() },
        })
        .catch(siNombreRepetido);
      if (permisos) {
        await tx.rolPermiso.deleteMany({ where: { rolId: id } });
        await this.guardarPermisos(tx, negocioId, id, permisos);
      }
      await registrarActividad(tx, negocioId, {
        accion: 'rol.editar',
        usuarioId: actorId,
        entidadId: id,
        entidad: antes.nombre,
        antes,
        despues: await this.paraRegistro(tx, id),
      });
    });
    return this.detalle(negocioId, id);
  }

  async eliminar(negocioId: string, actorId: string, id: string) {
    const rol = await this.buscar(negocioId, id);
    if (rol.esSistema) {
      throw new ConflictException('Los roles de sistema no se pueden eliminar');
    }
    await this.exigirGestionable(negocioId, actorId, id);
    try {
      // Sin pedir cupo: conCupo atiende de a una las altas de la empresa, y así
      // nadie reenvía una invitación con este rol mientras se elimina.
      await this.control.conCupo(negocioId, [], async (tx) => {
        const usuarios = await tx.usuario.count({ where: { rolId: id } });
        const invitaciones = await tx.invitacion.count({
          where: {
            rolId: id,
            estado: 'PENDIENTE',
            expiraEn: { gt: new Date() },
          },
        });
        if (usuarios || invitaciones) {
          const tiene = [
            usuarios &&
              `${cantidad(usuarios, 'usuario', 'usuarios')} (contando los desactivados)`,
            invitaciones &&
              cantidad(
                invitaciones,
                'invitación pendiente',
                'invitaciones pendientes',
              ),
          ].filter(Boolean);
          const antes = [
            usuarios && 'asignales otro rol a los usuarios',
            invitaciones && 'revocá las invitaciones',
          ].filter(Boolean);
          throw enUso(
            `El rol ${rol.nombre} tiene ${tiene.join(' y ')}. Para eliminarlo, antes ${antes.join(' y ')}.`,
          );
        }
        // Las invitaciones ya cerradas quedan en el historial con el nombre.
        await tx.invitacion.updateMany({
          where: { rolId: id },
          data: { rolId: null, rolNombre: rol.nombre },
        });
        const antes = await this.paraRegistro(tx, id);
        await tx.rol.delete({ where: { id } });
        await registrarActividad(tx, negocioId, {
          accion: 'rol.eliminar',
          usuarioId: actorId,
          entidadId: id,
          entidad: antes.nombre,
          antes,
        });
      });
    } catch (error) {
      // Se lo asignaron a alguien justo antes de borrarlo.
      if (codigoDe(error) === 'P2003') {
        throw enUso(`El rol ${rol.nombre} está en uso: no se puede eliminar`);
      }
      throw error;
    }
  }

  private async buscar(negocioId: string, id: string) {
    const rol = await this.prisma.deEmpresa(negocioId).rol.findUnique({
      where: { id },
      select: { clave: true, nombre: true, esSistema: true },
    });
    if (!rol) throw new NotFoundException('No existe ese rol');
    return rol;
  }

  // Lo que queda en el registro de actividad (HU-01-31).
  private async paraRegistro(tx: Prisma.TransactionClient, id: string) {
    const { permisos, ...rol } = await tx.rol.findUniqueOrThrow({
      where: { id },
      select: {
        nombre: true,
        descripcion: true,
        permisos: { select: { permiso: { select: { descripcion: true } } } },
      },
    });
    return { ...rol, permisos: permisos.map((p) => p.permiso.descripcion) };
  }

  private async detalle(negocioId: string, id: string) {
    const rol = (await this.listar(negocioId)).find((r) => r.id === id);
    if (!rol) throw new NotFoundException('No existe ese rol');
    return rol;
  }

  // Nadie cambia el rol que tiene asignado ni uno con más permisos que el suyo.
  private async exigirGestionable(
    negocioId: string,
    actorId: string,
    rolId: string,
  ) {
    const { rol } = await this.permisos.delUsuario(actorId);
    if (rol?.id === rolId) {
      throw new BadRequestException('No podés modificar tu propio rol');
    }
    await this.permisos.exigirRolNoSuperior(
      negocioId,
      actorId,
      rolId,
      'No podés modificar un rol que tenga más permisos que el tuyo',
    );
  }

  // Ajustar el stock sin poder verlo, por ejemplo, no serviría de nada.
  private exigirCompletos(permisos: CodigoPermiso[]) {
    const incompleto = permisoIncompleto(permisos);
    if (!incompleto) return;
    const { codigo, falta } = incompleto;
    throw new BadRequestException(
      `El permiso "${descripcionDe(codigo)}" necesita también "${descripcionDe(falta)}"`,
    );
  }

  private async exigirPropios(actorId: string, permisos: CodigoPermiso[]) {
    const { permisos: propios } = await this.permisos.delUsuario(actorId);
    if (permisos.every((permiso) => propios.includes(permiso))) return;
    throw new ForbiddenException('No podés dar permisos que vos no tenés');
  }

  private async guardarPermisos(
    tx: Prisma.TransactionClient,
    negocioId: string,
    rolId: string,
    codigos: CodigoPermiso[],
  ) {
    const permisos = await tx.permiso.findMany({
      where: { codigo: { in: codigos } },
      select: { id: true },
    });
    await tx.rolPermiso.createMany({
      data: permisos.map(({ id }) => ({ rolId, permisoId: id, negocioId })),
    });
  }
}
