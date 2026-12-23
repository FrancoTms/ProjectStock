import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ROLES_DE_SISTEMA } from '../permisos/catalogo.js';
import { ControlPlanService } from '../planes/control-plan.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

const funcionDe = new Map(ROLES_DE_SISTEMA.map((r) => [r.clave, r.funcion]));

@Injectable()
export class UsuariosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly control: ControlPlanService,
  ) {}

  async listar(negocioId: string) {
    return this.prisma.deEmpresa(negocioId).usuario.findMany({
      orderBy: [{ activo: 'desc' }, { nombre: 'asc' }],
      select: {
        id: true,
        nombre: true,
        email: true,
        activo: true,
        rol: { select: { id: true, clave: true, nombre: true } },
      },
    });
  }

  // El cambio rige desde el próximo pedido del usuario: los permisos se leen
  // de la base cada vez.
  async asignarRol(
    negocioId: string,
    actorId: string,
    usuarioId: string,
    rolId: string,
  ) {
    if (usuarioId === actorId) {
      throw new BadRequestException('No podés cambiar tu propio rol');
    }
    const db = this.prisma.deEmpresa(negocioId);
    const [usuario, rol] = await Promise.all([
      db.usuario.findUnique({
        where: { id: usuarioId },
        select: {
          rol: { select: { id: true, clave: true, esAdministrador: true } },
        },
      }),
      db.rol.findUnique({
        where: { id: rolId },
        select: { id: true, clave: true, esAdministrador: true },
      }),
    ]);
    if (!usuario) throw new NotFoundException('No existe ese usuario');
    if (!rol) throw new NotFoundException('No existe ese rol');
    if (usuario.rol?.clave === 'DUENO') {
      throw new ConflictException('El rol del Dueño no se puede cambiar');
    }
    if (rol.clave === 'DUENO') {
      throw new BadRequestException('La empresa tiene un solo Dueño');
    }

    // El rol tiene que estar en el plan.
    const funcion = rol.clave
      ? funcionDe.get(rol.clave as never)
      : 'ROLES_PERSONALIZADOS';
    if (funcion) await this.control.exigirFuncion(negocioId, funcion);

    const actualizar = (tx: typeof db) =>
      tx.usuario.update({
        where: { id: usuarioId },
        data: { rolId: rol.id },
        select: {
          id: true,
          nombre: true,
          email: true,
          rol: { select: { id: true, clave: true, nombre: true } },
        },
      });

    // Pasar a un rol de administrador ocupa un lugar más del cupo.
    if (rol.esAdministrador && !usuario.rol?.esAdministrador) {
      return this.control.conCupo(negocioId, ['administradores'], (tx) =>
        actualizar(tx as typeof db),
      );
    }
    return actualizar(db);
  }
}
