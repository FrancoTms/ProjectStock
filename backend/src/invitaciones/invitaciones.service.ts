import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { registrarActividad } from '../auditoria/registrar-actividad.js';
import { crearToken } from '../auth/token-enlace.js';
import { CorreoService } from '../correo/correo.service.js';
import { EstadoInvitacion, Prisma } from '../generated/prisma/client.js';
import { PermisosService } from '../permisos/permisos.service.js';
import { ControlPlanService } from '../planes/control-plan.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { cupos, UsuariosService } from '../usuarios/usuarios.service.js';
import { CrearInvitacionDto } from './dto/crear-invitacion.dto.js';

const HORAS_VALIDEZ = 72;

const envio = () => {
  const enviadaEn = new Date();
  const expiraEn = new Date(enviadaEn.getTime() + HORAS_VALIDEZ * 3_600_000);
  return { enviadaEn, expiraEn };
};

// Lo que ve el administrador. Nunca el token ni su hash.
const DATOS_INVITACION = {
  id: true,
  email: true,
  estado: true,
  enviadaEn: true,
  expiraEn: true,
  invitadoPor: { select: { nombre: true, apellido: true } },
  rol: { select: { id: true, nombre: true, esAdministrador: true } },
  rolNombre: true,
  sucursales: {
    select: { sucursal: { select: { id: true, nombre: true } } },
    orderBy: { sucursal: { nombre: 'asc' } },
  },
} satisfies Prisma.InvitacionSelect;

const aInvitacion = ({
  rol,
  rolNombre,
  sucursales,
  ...invitacion
}: Prisma.InvitacionGetPayload<{ select: typeof DATOS_INVITACION }>) => ({
  ...invitacion,
  // Al vencer nadie actualiza la fila: el estado sale de la fecha.
  estado:
    invitacion.estado === 'PENDIENTE' && invitacion.expiraEn <= new Date()
      ? EstadoInvitacion.EXPIRADA
      : invitacion.estado,
  // El rol se pudo eliminar después (HU-01-17): queda el nombre que tenía.
  rol: rol ?? {
    id: null,
    nombre: rolNombre ?? 'Rol eliminado',
    esAdministrador: false,
  },
  sucursales: sucursales.map(({ sucursal }) => sucursal),
});

type Invitacion = ReturnType<typeof aInvitacion>;

@Injectable()
export class InvitacionesService {
  private readonly logger = new Logger(InvitacionesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly control: ControlPlanService,
    private readonly permisos: PermisosService,
    private readonly usuarios: UsuariosService,
    private readonly correo: CorreoService,
    private readonly config: ConfigService,
  ) {}

  async crear(negocioId: string, actorId: string, dto: CrearInvitacionDto) {
    const { email } = dto;
    const rol = await this.usuarios.rolAsignable(negocioId, dto.rolId);
    await this.exigirRolNoSuperior(negocioId, actorId, rol.id);
    const sucursalIds = await this.sucursalesPara(
      negocioId,
      rol,
      dto.sucursalIds,
    );
    await this.exigirCorreoDisponible(email);

    const { token, tokenHash } = crearToken();
    // conCupo atiende de a una las altas de la empresa: dos pedidos a la vez no
    // crean dos invitaciones para el mismo correo.
    const invitacion = await this.control.conCupo(
      negocioId,
      cupos(rol),
      async (tx) => {
        const pendiente = await tx.invitacion.findFirst({
          where: { email, estado: 'PENDIENTE', expiraEn: { gt: new Date() } },
          select: DATOS_INVITACION,
        });
        if (pendiente) throw this.yaInvitado(aInvitacion(pendiente));

        // Las que vencieron sin usarse no impiden invitar de nuevo.
        await tx.invitacion.updateMany({
          where: { email, estado: 'PENDIENTE' },
          data: { estado: 'EXPIRADA' },
        });
        const { id } = await tx.invitacion.create({
          data: {
            negocioId,
            email,
            rolId: rol.id,
            tokenHash,
            ...envio(),
            invitadoPorId: actorId,
          },
          select: { id: true },
        });
        await tx.invitacionSucursal.createMany({
          data: sucursalIds.map((sucursalId) => ({
            invitacionId: id,
            sucursalId,
            negocioId,
          })),
        });
        return tx.invitacion
          .findUniqueOrThrow({ where: { id }, select: DATOS_INVITACION })
          .then(aInvitacion);
      },
    );

    try {
      await this.enviarEnlace(negocioId, actorId, invitacion, token);
    } catch (error) {
      // Sin el correo nadie tiene el enlace: se borra para poder reintentar.
      await this.prisma
        .deEmpresa(negocioId)
        .invitacion.deleteMany({ where: { id: invitacion.id, tokenHash } });
      throw this.errorDeEnvio(error);
    }
    // Recién ahora: si el correo no salió, no hubo invitación.
    await registrarActividad(this.prisma.deEmpresa(negocioId), negocioId, {
      accion: 'invitacion.enviar',
      usuarioId: actorId,
      entidadId: invitacion.id,
      entidad: email,
      despues: {
        rol: invitacion.rol.nombre,
        sucursales: invitacion.sucursales.map((s) => s.nombre),
      },
    });
    return invitacion;
  }

  listar(negocioId: string) {
    return this.prisma
      .deEmpresa(negocioId)
      .invitacion.findMany({
        orderBy: { enviadaEn: 'desc' },
        select: DATOS_INVITACION,
      })
      .then((invitaciones) => invitaciones.map(aInvitacion));
  }

  // Manda un enlace nuevo, con otras 72 horas; el anterior deja de funcionar.
  // Una vencida vuelve a quedar pendiente.
  async reenviar(negocioId: string, actorId: string, id: string) {
    const actual = await this.buscar(negocioId, id);
    if (!actual.rol.id) {
      throw new ConflictException(
        `El rol ${actual.rol.nombre} ya no existe. Enviá una invitación nueva con otro rol.`,
      );
    }
    await this.exigirRolNoSuperior(negocioId, actorId, actual.rol.id);
    await this.exigirCorreoDisponible(actual.email);

    const { token, tokenHash } = crearToken();
    // Con conCupo, igual que al crearla: no quedan dos pendientes para el mismo
    // correo.
    const invitacion = await this.control.conCupo(
      negocioId,
      cupos(actual.rol),
      async (tx) => {
        const otra = await tx.invitacion.findFirst({
          where: {
            id: { not: id },
            email: actual.email,
            estado: 'PENDIENTE',
            expiraEn: { gt: new Date() },
          },
          select: DATOS_INVITACION,
        });
        if (otra) throw this.yaInvitado(aInvitacion(otra));

        const { count } = await tx.invitacion.updateMany({
          where: {
            id,
            estado: { in: ['PENDIENTE', 'EXPIRADA'] },
            rolId: { not: null },
          },
          data: { estado: 'PENDIENTE', tokenHash, ...envio() },
        });
        if (count === 0) {
          throw new ConflictException(
            'Solo se puede reenviar una invitación pendiente o expirada',
          );
        }
        return tx.invitacion
          .findUniqueOrThrow({ where: { id }, select: DATOS_INVITACION })
          .then(aInvitacion);
      },
    );
    try {
      await this.enviarEnlace(negocioId, actorId, invitacion, token);
    } catch (error) {
      throw this.errorDeEnvio(error);
    }
    await registrarActividad(this.prisma.deEmpresa(negocioId), negocioId, {
      accion: 'invitacion.reenviar',
      usuarioId: actorId,
      entidadId: id,
      entidad: invitacion.email,
    });
    return invitacion;
  }

  // El enlace deja de funcionar en el momento. La condición sobre el estado se
  // evalúa al escribir: si justo la aceptaron, no se toca.
  async revocar(negocioId: string, actorId: string, id: string) {
    const { rol, email } = await this.buscar(negocioId, id);
    await this.exigirRolNoSuperior(
      negocioId,
      actorId,
      rol.id,
      'No podés revocar una invitación con un rol que tenga más permisos que el tuyo',
    );
    const count = await this.prisma
      .deEmpresa(negocioId)
      .$transaction(async (tx) => {
        const revocadas = await tx.invitacion.updateMany({
          where: { id, estado: 'PENDIENTE', expiraEn: { gt: new Date() } },
          data: { estado: 'REVOCADA' },
        });
        if (revocadas.count) {
          await registrarActividad(tx, negocioId, {
            accion: 'invitacion.revocar',
            usuarioId: actorId,
            entidadId: id,
            entidad: email,
          });
        }
        return revocadas.count;
      });
    const invitacion = await this.buscar(negocioId, id);
    if (count === 0) {
      throw new ConflictException(
        invitacion.estado === 'ACEPTADA'
          ? 'Esa invitación ya fue aceptada. Para quitarle el acceso, desactivá el usuario.'
          : 'Solo se puede revocar una invitación pendiente',
      );
    }
    return invitacion;
  }

  private async buscar(negocioId: string, id: string) {
    const invitacion = await this.prisma
      .deEmpresa(negocioId)
      .invitacion.findUnique({ where: { id }, select: DATOS_INVITACION });
    if (!invitacion) throw new NotFoundException('No existe esa invitación');
    return aInvitacion(invitacion);
  }

  // Sin rol, la invitación ya está cerrada: no hay nada que comparar.
  private async exigirRolNoSuperior(
    negocioId: string,
    actorId: string,
    rolId: string | null,
    mensaje = 'No podés invitar con un rol que tenga más permisos que el tuyo',
  ) {
    if (!rolId) return;
    await this.permisos.exigirRolNoSuperior(negocioId, actorId, rolId, mensaje);
  }

  // Un administrador accede a todas: si no se eligió ninguna queda la
  // principal, igual que en el alta con contraseña inicial.
  private async sucursalesPara(
    negocioId: string,
    rol: { esAdministrador: boolean },
    elegidas: string[] = [],
  ) {
    const ids = [...new Set(elegidas)];
    const db = this.prisma.deEmpresa(negocioId);
    if (!ids.length) {
      if (!rol.esAdministrador) {
        throw new BadRequestException('Elegí al menos una sucursal');
      }
      const principal = await db.sucursal.findFirstOrThrow({
        where: { esPrincipal: true },
        select: { id: true },
      });
      return [principal.id];
    }
    const validas = await db.sucursal.count({
      where: { id: { in: ids }, activa: true },
    });
    if (validas !== ids.length) {
      throw new BadRequestException(
        'Alguna de las sucursales elegidas no existe o está inactiva',
      );
    }
    return ids;
  }

  // Un correo pertenece a una sola empresa. Quien se registró y todavía no
  // tiene empresa sí puede recibir la invitación (HU-01-11). El correo es único
  // en todo el sistema, por eso se busca sin deEmpresa(); la respuesta no dice
  // de qué empresa es.
  private async exigirCorreoDisponible(email: string) {
    const usuario = await this.prisma.usuario.findUnique({
      where: { email },
      select: { negocioId: true },
    });
    if (!usuario?.negocioId) return;
    throw new ConflictException({
      statusCode: 409,
      error: 'Conflict',
      codigo: 'CORREO_NO_DISPONIBLE',
      message: 'Ese correo no está disponible',
    });
  }

  // Va la invitación para que la pantalla ofrezca reenviarla.
  private yaInvitado(invitacion: Invitacion) {
    return new ConflictException({
      statusCode: 409,
      error: 'Conflict',
      codigo: 'INVITACION_PENDIENTE',
      message: 'Ya hay una invitación pendiente para ese correo',
      invitacion,
    });
  }

  private errorDeEnvio(error: unknown) {
    this.logger.error('No se pudo enviar la invitación', error);
    return new ServiceUnavailableException({
      statusCode: 503,
      error: 'Service Unavailable',
      codigo: 'CORREO_NO_ENVIADO',
      message:
        'No pudimos enviar el correo de invitación. Probá de nuevo en unos minutos.',
    });
  }

  private async enviarEnlace(
    negocioId: string,
    actorId: string,
    { email, rol, sucursales }: Invitacion,
    token: string,
  ) {
    const db = this.prisma.deEmpresa(negocioId);
    const [empresa, actor] = await Promise.all([
      db.negocio.findFirstOrThrow({ select: { nombre: true } }),
      db.usuario.findUniqueOrThrow({
        where: { id: actorId },
        select: { nombre: true, apellido: true },
      }),
    ]);
    const quien = [actor.nombre, actor.apellido].filter(Boolean).join(' ');
    const donde = rol.esAdministrador
      ? 'todas'
      : sucursales.map((s) => s.nombre).join(', ');
    const web = this.config.get<string>('WEB_URL') ?? 'http://localhost:5173';
    // El token va después del # para que no quede en los logs de los servidores.
    const enlace = `${web}/invitacion#${token}`;
    await this.correo.enviar({
      para: email,
      asunto: `Te invitaron a ${empresa.nombre} en StockAI`,
      texto: [
        `${quien} te invitó a sumarte a ${empresa.nombre} en StockAI.`,
        `Rol: ${rol.nombre}\nSucursales: ${donde}`,
        `Para aceptar la invitación, entrá a este enlace:\n${enlace}`,
        `El enlace vence en ${HORAS_VALIDEZ} horas y se puede usar una sola vez.`,
        'Si no esperabas esta invitación, ignorá este correo.',
      ].join('\n\n'),
    });
  }
}
