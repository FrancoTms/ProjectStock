import { Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { PermisosService } from '../permisos/permisos.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AccesoSucursalesService } from '../sucursales/acceso-sucursales.service.js';
import { TIPOS_DE_AVISO, tiposPara, type TipoAviso } from './tipos.js';

const POR_PAGINA = 20;

// Centro de notificaciones de cada usuario (HU-01-29). Los avisos se crean con
// publicarAviso().
@Injectable()
export class AvisosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permisos: PermisosService,
    private readonly acceso: AccesoSucursalesService,
  ) {}

  // Del más nuevo al más viejo, de a una página.
  async listar(negocioId: string, usuarioId: string, antesDe?: string) {
    const filas = await this.prisma.deEmpresa(negocioId).avisoUsuario.findMany({
      where: await this.visibles(usuarioId),
      orderBy: [{ recibidoEn: 'desc' }, { avisoId: 'desc' }],
      // Uno de más, para saber si quedan anteriores.
      take: POR_PAGINA + 1,
      ...(antesDe && {
        cursor: { avisoId_usuarioId: { avisoId: antesDe, usuarioId } },
        skip: 1,
      }),
      select: {
        leidoEn: true,
        aviso: {
          select: {
            id: true,
            tipo: true,
            titulo: true,
            mensaje: true,
            creadoEn: true,
            sucursal: { select: { nombre: true } },
          },
        },
      },
    });
    return {
      avisos: filas.slice(0, POR_PAGINA).map(({ leidoEn, aviso }) => ({
        id: aviso.id,
        titulo: aviso.titulo,
        mensaje: aviso.mensaje,
        sucursal: aviso.sucursal?.nombre ?? null,
        ruta: TIPOS_DE_AVISO[aviso.tipo as TipoAviso].ruta,
        creadoEn: aviso.creadoEn,
        leido: leidoEn !== null,
      })),
      hayMas: filas.length > POR_PAGINA,
    };
  }

  async sinLeer(negocioId: string, usuarioId: string) {
    return this.prisma.deEmpresa(negocioId).avisoUsuario.count({
      where: { ...(await this.visibles(usuarioId)), leidoEn: null },
    });
  }

  // Repetirlo no cambia nada: queda la fecha de la primera lectura.
  async leer(negocioId: string, usuarioId: string, avisoId: string) {
    const db = this.prisma.deEmpresa(negocioId);
    const where = { ...(await this.visibles(usuarioId)), avisoId };
    if (!(await db.avisoUsuario.count({ where }))) {
      throw new NotFoundException('No encontrado');
    }
    await db.avisoUsuario.updateMany({
      where: { ...where, leidoEn: null },
      data: { leidoEn: new Date() },
    });
  }

  async leerTodos(negocioId: string, usuarioId: string) {
    await this.prisma.deEmpresa(negocioId).avisoUsuario.updateMany({
      where: { ...(await this.visibles(usuarioId)), leidoEn: null },
      data: { leidoEn: new Date() },
    });
  }

  // Además de haberlo recibido, tiene que seguir teniendo el permiso y la
  // sucursal: si se los quitan, el aviso deja de verse de inmediato.
  private async visibles(usuarioId: string) {
    const [{ permisos }, sucursales] = await Promise.all([
      this.permisos.delUsuario(usuarioId),
      this.acceso.disponibles(usuarioId),
    ]);
    return {
      usuarioId,
      enSistema: true,
      aviso: {
        tipo: { in: tiposPara(permisos) },
        OR: [
          { sucursalId: null },
          { sucursalId: { in: sucursales.map((s) => s.id) } },
        ],
      },
    } satisfies Prisma.AvisoUsuarioWhereInput;
  }
}
