import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { compare, hash } from 'bcrypt';
import { BCRYPT_ROUNDS } from '../auth/auth.service.js';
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
  constructor(private readonly prisma: PrismaService) {}

  obtener(usuarioId: string) {
    return this.prisma.usuario.findUniqueOrThrow({
      where: { id: usuarioId },
      select: DATOS_PERFIL,
    });
  }

  async actualizar(usuarioId: string, dto: ActualizarPerfilDto) {
    if (dto.email !== undefined && (await this.esCompartida(usuarioId))) {
      throw soloElAdministrador();
    }
    try {
      return await this.prisma.usuario.update({
        where: { id: usuarioId },
        data: dto,
        select: DATOS_PERFIL,
      });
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
    const { passwordHash, esCompartida } =
      await this.prisma.usuario.findUniqueOrThrow({
        where: { id: usuarioId },
        select: { passwordHash: true, esCompartida: true },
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
    await this.prisma.$transaction([
      this.prisma.usuario.update({
        where: { id: usuarioId },
        // Si era la contraseña inicial, ya definió la suya (HU-01-13).
        data: { passwordHash: nuevoHash, passwordInicial: false },
      }),
      // Se cierran las demás sesiones; la de este navegador sigue abierta.
      this.prisma.sesion.deleteMany({
        where: { usuarioId, id: { not: sesionId } },
      }),
      // Un enlace de recuperación pedido antes ya no tiene sentido.
      this.prisma.recuperacionPassword.deleteMany({ where: { usuarioId } }),
    ]);
  }

  // La cuenta del plan Intermedio que comparte todo el personal (HU-01-08).
  private async esCompartida(usuarioId: string) {
    const { esCompartida } = await this.prisma.usuario.findUniqueOrThrow({
      where: { id: usuarioId },
      select: { esCompartida: true },
    });
    return esCompartida;
  }
}
