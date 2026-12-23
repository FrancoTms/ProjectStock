import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { crearToken } from '../auth/token-enlace.js';
import { CorreoService } from '../correo/correo.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { PermisosService } from '../permisos/permisos.service.js';
import { ControlPlanService } from '../planes/control-plan.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { cupos, UsuariosService } from '../usuarios/usuarios.service.js';
import { CrearInvitacionDto } from './dto/crear-invitacion.dto.js';

const HORAS_VALIDEZ = 72;

const vencimiento = () => new Date(Date.now() + HORAS_VALIDEZ * 3_600_000);

// Lo que ve el administrador. Nunca el token ni su hash.
const DATOS_INVITACION = {
  id: true,
  email: true,
  estado: true,
  expiraEn: true,
  rol: { select: { id: true, nombre: true, esAdministrador: true } },
  sucursales: {
    select: { sucursal: { select: { id: true, nombre: true } } },
    orderBy: { sucursal: { nombre: 'asc' } },
  },
} satisfies Prisma.InvitacionSelect;

const aInvitacion = ({
  sucursales,
  ...invitacion
}: Prisma.InvitacionGetPayload<{ select: typeof DATOS_INVITACION }>) => ({
  ...invitacion,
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
            expiraEn: vencimiento(),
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
    return invitacion;
  }

  // Manda un enlace nuevo, con otras 72 horas; el anterior deja de funcionar.
  async reenviar(negocioId: string, actorId: string, id: string) {
    const db = this.prisma.deEmpresa(negocioId);
    const actual = await db.invitacion.findUnique({
      where: { id },
      select: { email: true, estado: true, rolId: true },
    });
    if (!actual) throw new NotFoundException('No existe esa invitación');
    await this.exigirRolNoSuperior(negocioId, actorId, actual.rolId);
    await this.exigirCorreoDisponible(actual.email);

    const { token, tokenHash } = crearToken();
    const { count } = await db.invitacion.updateMany({
      where: { id, estado: 'PENDIENTE' },
      data: { tokenHash, expiraEn: vencimiento() },
    });
    if (count === 0) {
      throw new ConflictException('Esa invitación ya no está pendiente');
    }
    const invitacion = aInvitacion(
      await db.invitacion.findUniqueOrThrow({
        where: { id },
        select: DATOS_INVITACION,
      }),
    );
    try {
      await this.enviarEnlace(negocioId, actorId, invitacion, token);
    } catch (error) {
      throw this.errorDeEnvio(error);
    }
    return invitacion;
  }

  private async exigirRolNoSuperior(
    negocioId: string,
    actorId: string,
    rolId: string,
  ) {
    const [{ permisos: propios }, delRol] = await Promise.all([
      this.permisos.delUsuario(actorId),
      this.prisma.deEmpresa(negocioId).rolPermiso.findMany({
        where: { rolId },
        select: { permiso: { select: { codigo: true } } },
      }),
    ]);
    const codigos: string[] = propios;
    if (delRol.every(({ permiso }) => codigos.includes(permiso.codigo))) return;
    throw new ForbiddenException(
      'No podés invitar con un rol que tenga más permisos que el tuyo',
    );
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
