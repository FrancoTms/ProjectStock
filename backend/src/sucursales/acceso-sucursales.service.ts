import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

type Contexto = {
  negocioId: string | null;
  sucursalActivaId: string | null;
  rol: { esAdministrador: boolean } | null;
};

// En qué sucursales puede ver y operar cada usuario (HU-01-22). El Dueño y los
// administradores, en todas; encargados y empleados, solo en las asignadas.
// Se lee de la base en cada pedido: quitar una sucursal rige de inmediato.
@Injectable()
export class AccesoSucursalesService {
  constructor(private readonly prisma: PrismaService) {}

  async disponibles(usuarioId: string) {
    return this.listar(usuarioId, await this.contexto(usuarioId));
  }

  // Para los módulos que operan por sucursal (stock, ventas, caja…). Una
  // sucursal de otra empresa responde igual que una sin acceso.
  async exigir(usuarioId: string, sucursalId: string) {
    const disponibles = await this.disponibles(usuarioId);
    if (disponibles.some((sucursal) => sucursal.id === sucursalId)) return;
    throw sinAcceso();
  }

  // Para lo que se aplica a varias sucursales a la vez, elegidas en la pantalla:
  // tiene que poder operar en todas.
  async exigirParaOperar(usuarioId: string, sucursalIds: string[]) {
    const disponibles = await this.disponibles(usuarioId);
    return sucursalIds.map((id) => {
      const sucursal = disponibles.find((s) => s.id === id);
      if (!sucursal) throw sinAcceso();
      if (sucursal.soloConsulta) throw fueraDelPlan();
      return sucursal;
    });
  }

  // La sucursal elegida en la barra superior (HU-01-23). sucursal null quiere
  // decir "todas", que solo pueden elegir el Dueño y los administradores.
  async activa(usuarioId: string) {
    const contexto = await this.contexto(usuarioId);
    const disponibles = await this.listar(usuarioId, contexto);
    const puedeVerTodas = esAdministrador(contexto) && disponibles.length > 1;
    const elegida = disponibles.find(
      (sucursal) => sucursal.id === contexto.sucursalActivaId,
    );
    let sucursal = elegida ?? null;
    // Con una sola, se usa esa. Si la elegida ya no está disponible, el
    // administrador pasa a ver todas y los demás, la primera que tengan.
    if (disponibles.length === 1) sucursal = disponibles[0];
    else if (!sucursal && !puedeVerTodas) sucursal = disponibles[0] ?? null;
    return { sucursal, disponibles, puedeVerTodas };
  }

  // Queda guardada: al volver a ingresar se abre la misma.
  async elegir(usuarioId: string, sucursalId: string | null) {
    if (sucursalId === null) {
      const { puedeVerTodas } = await this.activa(usuarioId);
      if (!puedeVerTodas) {
        throw new BadRequestException('Elegí una de tus sucursales');
      }
    } else {
      await this.exigir(usuarioId, sucursalId);
    }
    await this.prisma.usuario.update({
      where: { id: usuarioId },
      data: { sucursalActivaId: sucursalId },
    });
    return this.activa(usuarioId);
  }

  // Para registrar una operación (venta, ajuste, cobro…) hace falta una
  // sucursal concreta: con "todas" se rechaza.
  async paraOperar(usuarioId: string) {
    const { sucursal } = await this.activa(usuarioId);
    if (sucursal?.soloConsulta) throw fueraDelPlan();
    if (sucursal) return sucursal.id;
    throw new BadRequestException({
      statusCode: 400,
      error: 'Bad Request',
      codigo: 'ELEGIR_SUCURSAL',
      message:
        'Para registrar operaciones elegí una sucursal en la barra superior',
    });
  }

  // Para consultar: la elegida o, con "todas", cada una de las disponibles.
  async paraConsultar(usuarioId: string) {
    const { sucursal, disponibles } = await this.activa(usuarioId);
    return sucursal ? [sucursal.id] : disponibles.map((s) => s.id);
  }

  private contexto(usuarioId: string): Promise<Contexto> {
    return this.prisma.usuario.findUniqueOrThrow({
      where: { id: usuarioId },
      select: {
        negocioId: true,
        sucursalActivaId: true,
        rol: { select: { esAdministrador: true } },
      },
    });
  }

  private async listar(usuarioId: string, contexto: Contexto) {
    if (!contexto.negocioId) return [];
    return this.prisma.deEmpresa(contexto.negocioId).sucursal.findMany({
      where: {
        activa: true,
        ...(esAdministrador(contexto)
          ? {}
          : { usuarios: { some: { usuarioId } } }),
      },
      orderBy: [{ esPrincipal: 'desc' }, { nombre: 'asc' }],
      select: { id: true, nombre: true, esPrincipal: true, soloConsulta: true },
    });
  }
}

const sinAcceso = () =>
  new ForbiddenException({
    statusCode: 403,
    error: 'Forbidden',
    codigo: 'SIN_ACCESO_SUCURSAL',
    message: 'No tenés acceso a esa sucursal',
  });

// Quedó fuera del plan tras una baja (HU-01-42).
const fueraDelPlan = () =>
  new ForbiddenException({
    statusCode: 403,
    error: 'Forbidden',
    codigo: 'SUCURSAL_SOLO_CONSULTA',
    message:
      'Tu plan no incluye esta sucursal: podés consultarla, pero no registrar operaciones',
  });

const esAdministrador = (contexto: Contexto) =>
  contexto.rol?.esAdministrador ?? false;
