import { ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

// En qué sucursales puede ver y operar cada usuario (HU-01-22). El Dueño y los
// administradores, en todas; encargados y empleados, solo en las asignadas.
// Se lee de la base en cada pedido: quitar una sucursal rige de inmediato.
@Injectable()
export class AccesoSucursalesService {
  constructor(private readonly prisma: PrismaService) {}

  async disponibles(usuarioId: string) {
    const usuario = await this.prisma.usuario.findUniqueOrThrow({
      where: { id: usuarioId },
      select: { negocioId: true, rol: { select: { esAdministrador: true } } },
    });
    if (!usuario.negocioId) return [];
    const todas = usuario.rol?.esAdministrador ?? false;
    return this.prisma.deEmpresa(usuario.negocioId).sucursal.findMany({
      where: {
        activa: true,
        ...(todas ? {} : { usuarios: { some: { usuarioId } } }),
      },
      orderBy: [{ esPrincipal: 'desc' }, { nombre: 'asc' }],
      select: { id: true, nombre: true, esPrincipal: true },
    });
  }

  // Para los módulos que operan por sucursal (stock, ventas, caja…). Una
  // sucursal de otra empresa responde igual que una sin acceso.
  async exigir(usuarioId: string, sucursalId: string) {
    const disponibles = await this.disponibles(usuarioId);
    if (disponibles.some((sucursal) => sucursal.id === sucursalId)) return;
    throw new ForbiddenException({
      statusCode: 403,
      error: 'Forbidden',
      codigo: 'SIN_ACCESO_SUCURSAL',
      message: 'No tenés acceso a esa sucursal',
    });
  }
}
