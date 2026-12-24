import {
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
} from '@nestjs/common';
import { hash } from 'bcrypt';
import { registrarActividad } from '../auditoria/registrar-actividad.js';
import { BCRYPT_ROUNDS } from '../auth/auth.service.js';
import { SesionesService } from '../auth/sesiones.service.js';
import { hashToken } from '../auth/token-enlace.js';
import { publicarAviso } from '../avisos/publicar-aviso.js';
import { Prisma } from '../generated/prisma/client.js';
import { ControlPlanService } from '../planes/control-plan.service.js';
import { enModoConsulta } from '../planes/vencimiento.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { cupos } from '../usuarios/usuarios.service.js';
import { AceptarConCuentaNuevaDto } from './dto/aceptar-invitacion.dto.js';

const DATOS_INVITACION = {
  id: true,
  negocioId: true,
  email: true,
  tokenHash: true,
  estado: true,
  expiraEn: true,
  negocio: {
    select: {
      nombre: true,
      estado: true,
      zonaHoraria: true,
      suscripcion: { select: { venceEn: true } },
    },
  },
  rol: {
    select: { id: true, nombre: true, clave: true, esAdministrador: true },
  },
  sucursales: {
    select: { sucursal: { select: { id: true, nombre: true } } },
    orderBy: { sucursal: { nombre: 'asc' } },
  },
} satisfies Prisma.InvitacionSelect;

type Fila = Prisma.InvitacionGetPayload<{ select: typeof DATOS_INVITACION }>;
type Invitacion = Fila & { rol: NonNullable<Fila['rol']> };

const PEDIR_OTRA = 'Pedile una invitación nueva a quien te invitó.';

const enlaceInservible = (codigo: string, motivo: string) =>
  new GoneException({
    statusCode: 410,
    error: 'Gone',
    codigo,
    message: `${motivo} ${PEDIR_OTRA}`,
  });

const accesoRechazado = (codigo: string, message: string) =>
  new ForbiddenException({
    statusCode: 403,
    error: 'Forbidden',
    codigo,
    message,
  });

const conflicto = (codigo: string, message: string) =>
  new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    codigo,
    message,
  });

const yaTieneEmpresa = () =>
  conflicto(
    'CORREO_NO_DISPONIBLE',
    'Tu cuenta ya pertenece a una empresa: no podés sumarte a otra con el mismo correo.',
  );

@Injectable()
export class AceptacionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly control: ControlPlanService,
    private readonly sesiones: SesionesService,
  ) {}

  // Lo que se muestra antes de aceptar. Solo lo ve quien tiene el enlace.
  async consultar(token: string) {
    const invitacion = await this.vigente(token);
    const { email, expiraEn, negocio, rol, sucursales } = invitacion;
    const cuenta = await this.prisma.usuario.findUnique({
      where: { email },
      select: { negocioId: true },
    });
    if (cuenta?.negocioId) throw yaTieneEmpresa();
    return {
      email,
      expiraEn,
      empresa: negocio.nombre,
      rol: { nombre: rol.nombre, esAdministrador: rol.esAdministrador },
      sucursales: sucursales.map(({ sucursal }) => sucursal),
      // Si ya tiene cuenta, la acepta con esa: no se crea otra.
      tieneCuenta: cuenta !== null,
    };
  }

  async aceptarConCuentaNueva(
    { token, nombre, password }: AceptarConCuentaNuevaDto,
    userAgent?: string,
  ) {
    const invitacion = await this.vigente(token);
    const { email, negocioId, rol } = invitacion;
    const passwordHash = await hash(password, BCRYPT_ROUNDS);
    try {
      const usuarioId = await this.usar(invitacion, async (tx) => {
        const { id } = await tx.usuario.create({
          data: {
            negocioId,
            rolId: rol.id,
            nombre,
            email,
            passwordHash,
            // El enlace le llegó a ese correo: ya es suyo (HU-01-14).
            emailVerificado: true,
            ultimoAcceso: new Date(),
          },
          select: { id: true },
        });
        return id;
      });
      return { token: await this.sesiones.crear(usuarioId, userAgent) };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw conflicto(
          'CUENTA_EXISTENTE',
          'Ya existe una cuenta con ese correo. Iniciá sesión para aceptar la invitación.',
        );
      }
      throw error;
    }
  }

  async aceptar(usuario: { id: string; email: string }, token: string) {
    const invitacion = await this.vigente(token);
    const { email, negocioId, rol } = invitacion;
    if (usuario.email !== email) {
      throw accesoRechazado(
        'OTRA_CUENTA',
        `La invitación es para ${email}. Iniciá sesión con esa cuenta para aceptarla.`,
      );
    }
    await this.usar(invitacion, async (tx) => {
      // Va en SQL porque el `tx` solo alcanza a los usuarios que ya son de la
      // empresa. La condición sobre negocio_id se evalúa al escribir: si la
      // cuenta creó o se sumó a otra empresa mientras tanto, no se toca.
      const filas = await tx.$executeRaw`
        UPDATE usuarios
        SET negocio_id = ${negocioId}, rol_id = ${rol.id}, email_verificado = true, actualizado_en = ${new Date()}
        WHERE id = ${usuario.id} AND negocio_id IS NULL`;
      if (filas === 0) throw yaTieneEmpresa();
      return usuario.id;
    });
  }

  // Todo o nada: marca la invitación como aceptada, asocia la cuenta con
  // `asociar` y le asigna las sucursales.
  private async usar(
    invitacion: Invitacion,
    asociar: (tx: Prisma.TransactionClient) => Promise<string>,
  ) {
    const { id, negocioId, email, tokenHash, rol, sucursales } = invitacion;
    try {
      return await this.control.conCupo(negocioId, cupos(rol), async (tx) => {
        // Otra vez, ya con el plan bloqueado: pudo cambiar mientras tanto.
        await this.exigirPlan(invitacion, tx);
        const ahora = new Date();
        const { count } = await tx.invitacion.updateMany({
          where: {
            id,
            tokenHash,
            estado: 'PENDIENTE',
            expiraEn: { gt: ahora },
          },
          data: { estado: 'ACEPTADA', aceptadaEn: ahora },
        });
        // Se usó, se revocó o se reenvió después de haberla leído.
        if (count === 0) {
          throw enlaceInservible(
            'INVITACION_NO_VIGENTE',
            'Esta invitación ya no está vigente.',
          );
        }
        const usuarioId = await asociar(tx);
        if (rol.clave === 'DUENO') await this.activarEmpresa(tx, negocioId);
        await tx.usuarioSucursal.createMany({
          data: sucursales.map(({ sucursal }) => ({
            usuarioId,
            sucursalId: sucursal.id,
            negocioId,
          })),
        });
        const { nombre } = await tx.usuario.findUniqueOrThrow({
          where: { id: usuarioId },
          select: { nombre: true },
        });
        await publicarAviso(tx, negocioId, {
          tipo: 'INVITACION_ACEPTADA',
          titulo: 'Aceptaron una invitación',
          mensaje: `${nombre} se sumó a la empresa con el rol ${rol.nombre}.`,
          excepto: usuarioId,
        });
        await registrarActividad(tx, negocioId, {
          accion: 'invitacion.aceptar',
          usuarioId,
          entidadId: id,
          entidad: email,
          despues: {
            nombre,
            rol: rol.nombre,
            sucursales: sucursales.map(({ sucursal }) => sucursal.nombre),
          },
        });
        return usuarioId;
      });
    } catch (error) {
      // El mensaje original le habla al administrador ("Tu plan permite…").
      if (
        error instanceof ForbiddenException &&
        (error.getResponse() as { codigo?: string }).codigo ===
          'LIMITE_ALCANZADO'
      ) {
        throw accesoRechazado(
          'SIN_LUGAR',
          'La empresa llegó al límite de usuarios de su plan. Contactá al administrador.',
        );
      }
      throw error;
    }
  }

  // Fin del alta asistida (HU-01-37): ya tiene Dueño, así que empieza a operar.
  private async activarEmpresa(
    tx: Prisma.TransactionClient,
    negocioId: string,
  ) {
    const { count } = await tx.negocio.updateMany({
      where: { estado: 'PENDIENTE' },
      data: { estado: 'ACTIVO' },
    });
    if (!count) return;
    await tx.eventoEmpresa.create({
      data: { negocioId, tipo: 'ACTIVACION' },
    });
  }

  // La empresa sale de la invitación y no de una sesión: por eso se busca sin
  // deEmpresa(). El token es único en todo el sistema.
  private async vigente(token: string): Promise<Invitacion> {
    const invitacion = await this.prisma.invitacion.findUnique({
      where: { tokenHash: hashToken(token) },
      select: DATOS_INVITACION,
    });
    if (!invitacion) {
      // Al reenviarla cambia el token, así que el anterior tampoco aparece.
      throw enlaceInservible(
        'INVITACION_INVALIDA',
        'Este enlace no es válido o se reemplazó por uno más nuevo.',
      );
    }
    const { estado, expiraEn, negocio, rol } = invitacion;
    if (estado === 'ACEPTADA') {
      throw enlaceInservible('INVITACION_USADA', 'Esta invitación ya se usó.');
    }
    if (estado === 'REVOCADA') {
      throw enlaceInservible(
        'INVITACION_REVOCADA',
        'Esta invitación fue revocada.',
      );
    }
    // Un rol con invitaciones vigentes no se puede eliminar (HU-01-17).
    if (estado === 'EXPIRADA' || expiraEn <= new Date() || !rol) {
      throw enlaceInservible('INVITACION_VENCIDA', 'Esta invitación venció.');
    }
    // En un alta asistida, la empresa espera justamente a que el Dueño acepte.
    const esperaAlDueno =
      negocio.estado === 'PENDIENTE' && rol.clave === 'DUENO';
    if (negocio.estado !== 'ACTIVO' && !esperaAlDueno) {
      throw accesoRechazado(
        'EMPRESA_NO_DISPONIBLE',
        `${negocio.nombre} no está activa en StockAI. Contactá al administrador.`,
      );
    }
    // Con el plan vencido la empresa no puede sumar usuarios (HU-01-43).
    if (enModoConsulta(negocio.suscripcion?.venceEn, negocio.zonaHoraria)) {
      throw accesoRechazado(
        'EMPRESA_NO_DISPONIBLE',
        `Por ahora ${negocio.nombre} no puede sumar usuarios. Contactá al administrador.`,
      );
    }
    const vigente = { ...invitacion, rol };
    await this.exigirPlan(vigente);
    return vigente;
  }

  // La invitación al Dueño (HU-01-37) vale en cualquier plan; las demás, solo
  // mientras el plan incluya las invitaciones.
  private async exigirPlan(
    { negocioId, negocio, rol }: Invitacion,
    tx?: Prisma.TransactionClient,
  ) {
    if (rol.clave === 'DUENO') return;
    if (await this.control.incluyeFuncion(negocioId, 'INVITACIONES', tx)) {
      return;
    }
    throw accesoRechazado(
      'PLAN_SIN_INVITACIONES',
      `El plan actual de ${negocio.nombre} no permite sumar usuarios por invitación. Contactá al administrador.`,
    );
  }
}
