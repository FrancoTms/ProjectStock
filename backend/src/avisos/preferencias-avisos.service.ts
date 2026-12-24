import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PermisosService } from '../permisos/permisos.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { GuardarPreferenciaDto } from './dto/guardar-preferencia.dto.js';
import { CANALES_INICIALES, TIPOS_DE_AVISO, tiposPara } from './tipos.js';

// Qué avisos recibe cada usuario y por qué canal (HU-01-30). Se miran al publicar
// cada aviso: un cambio vale para los siguientes y no toca los que ya llegaron.
@Injectable()
export class PreferenciasAvisosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permisos: PermisosService,
  ) {}

  // Solo los tipos que puede recibir con su rol.
  async listar(negocioId: string, usuarioId: string) {
    const [tipos, guardadas] = await Promise.all([
      this.disponibles(usuarioId),
      this.prisma.deEmpresa(negocioId).preferenciaAviso.findMany({
        where: { usuarioId },
        select: { tipo: true, sistema: true, correo: true },
      }),
    ]);
    return tipos.map((tipo) => {
      const { nombre, descripcion, obligatorio } = TIPOS_DE_AVISO[tipo];
      const { sistema, correo } = obligatorio
        ? { sistema: true, correo: true }
        : (guardadas.find((p) => p.tipo === tipo) ?? CANALES_INICIALES);
      return { tipo, nombre, descripcion, obligatorio, sistema, correo };
    });
  }

  async guardar(
    negocioId: string,
    usuarioId: string,
    codigo: string,
    { sistema, correo }: GuardarPreferenciaDto,
  ) {
    const tipo = (await this.disponibles(usuarioId)).find((t) => t === codigo);
    if (!tipo) throw new NotFoundException('No encontrado');
    if (TIPOS_DE_AVISO[tipo].obligatorio) {
      throw new BadRequestException(
        'Los avisos de seguridad de la cuenta no se pueden desactivar',
      );
    }
    await this.prisma.deEmpresa(negocioId).preferenciaAviso.upsert({
      where: { usuarioId_tipo: { usuarioId, tipo } },
      create: { usuarioId, negocioId, tipo, sistema, correo },
      update: { sistema, correo },
    });
  }

  private async disponibles(usuarioId: string) {
    return tiposPara((await this.permisos.delUsuario(usuarioId)).permisos);
  }
}
