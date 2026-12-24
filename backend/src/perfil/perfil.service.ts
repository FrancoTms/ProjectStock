import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { compare, hash } from 'bcrypt';
import {
  nombreCompleto,
  registrarActividad,
} from '../auditoria/registrar-actividad.js';
import { BCRYPT_ROUNDS } from '../auth/auth.service.js';
import { VerificacionService } from '../auth/verificacion.service.js';
import { avisarSeguridad } from '../avisos/publicar-aviso.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ActualizarPerfilDto } from './dto/actualizar-perfil.dto.js';
import { CambiarPasswordDto } from './dto/cambiar-password.dto.js';

// Lo que el usuario puede ver de su cuenta. Nunca el hash de la contraseña.
const DATOS_PERFIL = {
  nombre: true,
  apellido: true,
  email: true,
  esCompartida: true,
  actualizadoEn: true,
} satisfies Prisma.UsuarioSelect;

const soloElAdministrador = () =>
  new ForbiddenException(
    'La cuenta compartida no puede cambiar su correo ni su contraseña: lo hace el administrador',
  );

@Injectable()
export class PerfilService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly verificacion: VerificacionService,
  ) {}

  obtener(usuarioId: string) {
    return this.prisma.usuario.findUniqueOrThrow({
      where: { id: usuarioId },
      select: DATOS_PERFIL,
    });
  }

  async actualizar(usuarioId: string, dto: ActualizarPerfilDto) {
    const cambiaCorreo =
      dto.email !== undefined &&
      (await this.esOtroCorreo(usuarioId, dto.email));
    try {
      const perfil = await this.prisma.$transaction(async (tx) => {
        const { negocioId, ...antes } = await tx.usuario.findUniqueOrThrow({
          where: { id: usuarioId },
          select: {
            nombre: true,
            apellido: true,
            email: true,
            negocioId: true,
          },
        });
        const guardado = await tx.usuario.update({
          where: { id: usuarioId },
          data: {
            nombre: dto.nombre,
            apellido: dto.apellido,
            email: dto.email,
            // El correo nuevo hay que verificarlo (HU-01-14).
            emailVerificado: cambiaCorreo ? false : undefined,
          },
          select: DATOS_PERFIL,
        });
        // El registro de actividad es de la empresa: sin una, no hay dónde.
        if (negocioId) {
          const { nombre, apellido, email } = guardado;
          await registrarActividad(tx, negocioId, {
            accion: 'usuario.editar',
            usuarioId,
            entidadId: usuarioId,
            entidad: nombreCompleto(antes),
            antes,
            despues: { nombre, apellido, email },
          });
        }
        return guardado;
      });
      if (cambiaCorreo) this.verificacion.reenviarSinEsperar(usuarioId);
      return perfil;
    } catch (error) {
      // Igual que en el registro: la unicidad del correo la asegura el índice.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Ese correo ya está en uso');
      }
      throw error;
    }
  }

  async cambiarPassword(
    usuarioId: string,
    sesionId: string,
    { passwordActual, passwordNueva }: CambiarPasswordDto,
  ) {
    const { passwordHash, esCompartida, passwordInicial } =
      await this.prisma.usuario.findUniqueOrThrow({
        where: { id: usuarioId },
        select: {
          passwordHash: true,
          esCompartida: true,
          passwordInicial: true,
        },
      });
    if (esCompartida) throw soloElAdministrador();
    // 400 y no 401: un 401 hace que el front cierre la sesión.
    if (!(await compare(passwordActual, passwordHash))) {
      throw new BadRequestException('La contraseña actual no es correcta');
    }
    if (passwordNueva === passwordActual) {
      throw new BadRequestException(
        'La contraseña nueva tiene que ser distinta de la actual',
      );
    }

    const nuevoHash = await hash(passwordNueva, BCRYPT_ROUNDS);
    await this.prisma.$transaction(async (tx) => {
      await tx.usuario.update({
        where: { id: usuarioId },
        // Si era la contraseña inicial, ya definió la suya (HU-01-13).
        data: { passwordHash: nuevoHash, passwordInicial: false },
      });
      // Se cierran las demás sesiones; la de este navegador sigue abierta.
      await tx.sesion.deleteMany({
        where: { usuarioId, id: { not: sesionId } },
      });
      // Un enlace de recuperación pedido antes ya no tiene sentido.
      await tx.recuperacionPassword.deleteMany({ where: { usuarioId } });
      // Definir la propia en el primer ingreso es un paso obligatorio, no un
      // cambio que haya que vigilar.
      if (!passwordInicial) {
        await avisarSeguridad(tx, usuarioId, {
          titulo: 'Cambió la contraseña de tu cuenta',
          mensaje:
            'Se cambió desde tu perfil. Si no fuiste vos, recuperá tu contraseña desde el inicio de sesión.',
        });
      }
    });
  }

  // La cuenta que comparte todo el personal no puede cambiarlo (HU-01-08).
  private async esOtroCorreo(usuarioId: string, email: string) {
    const actual = await this.prisma.usuario.findUniqueOrThrow({
      where: { id: usuarioId },
      select: { email: true, esCompartida: true },
    });
    if (actual.esCompartida) throw soloElAdministrador();
    return actual.email !== email;
  }
}
