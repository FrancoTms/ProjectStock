import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { compare } from 'bcrypt';
import {
  nombreCompleto,
  registrarActividad,
} from '../auditoria/registrar-actividad.js';
import { avisarSeguridad } from '../avisos/publicar-aviso.js';
import type { Prisma } from '../generated/prisma/client.js';
import { ControlPlanService } from '../planes/control-plan.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

const DATOS_PERSONA = {
  id: true,
  nombre: true,
  apellido: true,
  activo: true,
  esCompartida: true,
  passwordInicial: true,
  emailVerificado: true,
  rolId: true,
  rol: { select: { clave: true, esAdministrador: true } },
} satisfies Prisma.UsuarioSelect;

type Persona = Prisma.UsuarioGetPayload<{ select: typeof DATOS_PERSONA }>;

// Transferencia de titularidad (HU-01-32): el Dueño le pasa su rol a otro usuario
// de la empresa y queda como Administrador. Es la única forma de cambiar al Dueño,
// así que la empresa siempre tiene exactamente uno.
@Injectable()
export class TitularidadService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly control: ControlPlanService,
  ) {}

  async transferir(
    negocioId: string,
    actorId: string,
    usuarioId: string,
    password: string,
  ) {
    const db = this.prisma.deEmpresa(negocioId);
    const { passwordHash, ...actor } = await db.usuario.findUniqueOrThrow({
      where: { id: actorId },
      select: { ...DATOS_PERSONA, passwordHash: true },
    });
    // No es un permiso: no se le puede dar a otro rol.
    if (actor.rol?.clave !== 'DUENO') {
      throw new ForbiddenException(
        'Solo el Dueño puede transferir la titularidad de la empresa',
      );
    }
    // 400 y no 401: un 401 hace que el front cierre la sesión.
    if (!(await compare(password, passwordHash))) {
      throw new BadRequestException('La contraseña actual no es correcta');
    }
    if (usuarioId === actorId) {
      throw new BadRequestException('Ya sos el Dueño de la empresa');
    }
    const elegido = await db.usuario.findUnique({
      where: { id: usuarioId },
      select: DATOS_PERSONA,
    });
    if (!elegido) throw new NotFoundException('No existe ese usuario');
    this.exigirQuePuedaSerDueno(elegido);
    // El cambio se informa por correo a los dos, y a uno sin verificar no se manda.
    if (!actor.emailVerificado) {
      throw new ConflictException(
        'Antes de transferir la titularidad tenés que verificar tu correo',
      );
    }

    // El Dueño anterior sigue siendo administrador: si el nuevo no lo era, hay uno
    // más. conCupo() además evita que se crucen dos transferencias o una baja de plan.
    const recursos = elegido.rol?.esAdministrador
      ? []
      : (['administradores'] as const);
    await this.control.conCupo(negocioId, [...recursos], async (tx) => {
      await this.exigirSinBajaDePlan(tx, negocioId);
      const roles = await tx.rol.findMany({
        where: { clave: { in: ['DUENO', 'ADMINISTRADOR'] } },
        select: { id: true, clave: true },
      });
      const rolDe = (clave: string) => roles.find((r) => r.clave === clave)!.id;

      // Las condiciones se vuelven a evaluar en la base: alguno de los dos pudo
      // cambiar después de los controles de arriba.
      const nuevo = await tx.usuario.updateMany({
        where: {
          id: usuarioId,
          activo: true,
          rolId: elegido.rolId,
          esCompartida: false,
          passwordInicial: false,
          emailVerificado: true,
        },
        data: { rolId: rolDe('DUENO') },
      });
      const anterior = await tx.usuario.updateMany({
        where: { id: actorId, activo: true, rolId: actor.rolId },
        data: { rolId: rolDe('ADMINISTRADOR') },
      });
      if (anterior.count !== 1 || nuevo.count !== 1) {
        throw new ConflictException(
          'Los datos cambiaron mientras confirmabas. Revisalos y probá de nuevo.',
        );
      }
      await this.informar(tx, negocioId, actor, elegido);
    });
  }

  private exigirQuePuedaSerDueno(elegido: Persona) {
    if (!elegido.activo) {
      throw new ConflictException(
        'Ese usuario está desactivado: reactivalo antes de transferirle la titularidad',
      );
    }
    if (elegido.esCompartida) {
      throw new ConflictException(
        'La cuenta compartida del personal no puede ser Dueño: elegí a una persona con cuenta propia',
      );
    }
    // La contraseña inicial la conoce quien creó la cuenta.
    if (elegido.passwordInicial) {
      throw new ConflictException(
        `${elegido.nombre} todavía no definió su propia contraseña: tiene que ingresar al menos una vez`,
      );
    }
    if (!elegido.emailVerificado) {
      throw new ConflictException(
        `${elegido.nombre} todavía no verificó su correo`,
      );
    }
  }

  // Al pedir la baja se eligió qué cuentas se conservan además de la del Dueño: con
  // otro Dueño esa elección ya no vale, y el anterior quedaría desactivado.
  private async exigirSinBajaDePlan(
    tx: Prisma.TransactionClient,
    negocioId: string,
  ) {
    const { planBajaId } = await tx.suscripcion.findUniqueOrThrow({
      where: { negocioId },
      select: { planBajaId: true },
    });
    if (planBajaId) {
      throw new ConflictException(
        'Hay una baja de plan programada: cancelala desde Mi plan antes de transferir la titularidad',
      );
    }
  }

  private async informar(
    tx: Prisma.TransactionClient,
    negocioId: string,
    anterior: Persona,
    nuevo: Persona,
  ) {
    const { nombre: empresa } = await tx.negocio.findUniqueOrThrow({
      where: { id: negocioId },
      select: { nombre: true },
    });
    await registrarActividad(tx, negocioId, {
      accion: 'empresa.transferir_titularidad',
      usuarioId: anterior.id,
      entidadId: negocioId,
      entidad: empresa,
      antes: { titular: nombreCompleto(anterior) },
      despues: { titular: nombreCompleto(nuevo) },
    });
    // Es un cambio de acceso: llega siempre, también por correo.
    await avisarSeguridad(tx, nuevo.id, {
      titulo: `Ahora sos Dueño de ${empresa}`,
      mensaje: `${nombreCompleto(anterior)} te transfirió la titularidad de la empresa. Desde ahora tenés todos los permisos, incluido el plan.`,
    });
    await avisarSeguridad(tx, anterior.id, {
      titulo: `Transferiste la titularidad de ${empresa}`,
      mensaje: `${nombreCompleto(nuevo)} ahora es Dueño de la empresa y tu cuenta quedó como Administrador. Si no fuiste vos, cambiá tu contraseña y comunicate con StockAI.`,
    });
  }
}
