import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { publicarAviso } from '../../avisos/publicar-aviso.js';
import { Prisma } from '../../generated/prisma/client.js';
import { BajaPlanService } from '../../planes/baja-plan.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { ListarEmpresasDto } from './dto/listar-empresas.dto.js';

const PLAN = { select: { codigo: true, nombre: true } } as const;

const DATOS_LISTADO = {
  id: true,
  nombre: true,
  razonSocial: true,
  cuit: true,
  estado: true,
  creadoEn: true,
  suscripcion: {
    select: { plan: PLAN, planSolicitado: PLAN, solicitadoEn: true },
  },
  _count: { select: { usuarios: { where: { activo: true } } } },
} satisfies Prisma.NegocioSelect;

type FilaListado = Prisma.NegocioGetPayload<{ select: typeof DATOS_LISTADO }>;

const noEncontrada = () => new NotFoundException('No encontramos esa empresa');

// Gestión de las empresas clientes desde el panel de StockAI (HU-01-36). Acá
// no aplica el aislamiento por empresa: el equipo de StockAI las ve a todas,
// pero solo sus datos de cuenta, no su operación.
@Injectable()
export class EmpresasPlataformaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bajas: BajaPlanService,
  ) {}

  async listar({ buscar, estado, plan }: ListarEmpresasDto) {
    const where: Prisma.NegocioWhereInput = {
      ...(estado && { estado }),
      ...(plan && { suscripcion: { plan: { codigo: plan } } }),
      ...(buscar && {
        OR: [
          { nombre: { contains: buscar } },
          { razonSocial: { contains: buscar } },
          { cuit: { contains: buscar } },
        ],
      }),
    };
    const empresas = await this.prisma.negocio.findMany({
      where,
      select: DATOS_LISTADO,
      orderBy: { creadoEn: 'desc' },
    });
    const accesos = await this.ultimosAccesos(empresas.map((e) => e.id));
    return empresas.map((empresa) =>
      this.aFila(empresa, accesos.get(empresa.id) ?? null),
    );
  }

  async detalle(id: string) {
    const empresa = await this.prisma.negocio.findUnique({
      where: { id },
      select: {
        ...DATOS_LISTADO,
        email: true,
        telefono: true,
        _count: {
          select: {
            usuarios: { where: { activo: true } },
            sucursales: { where: { activa: true } },
          },
        },
        usuarios: {
          where: { rol: { clave: 'DUENO' } },
          select: { nombre: true, email: true },
          take: 1,
        },
        eventos: {
          orderBy: { creadoEn: 'desc' },
          select: {
            id: true,
            tipo: true,
            motivo: true,
            creadoEn: true,
            admin: { select: { nombre: true } },
            planAnterior: PLAN,
            planNuevo: PLAN,
          },
        },
      },
    });
    if (!empresa) throw noEncontrada();
    const accesos = await this.ultimosAccesos([id]);
    const { usuarios, eventos, email, telefono, _count } = empresa;
    return {
      ...this.aFila(empresa, accesos.get(id) ?? null),
      email,
      telefono,
      dueno: usuarios[0] ?? null,
      sucursales: _count.sucursales,
      historial: eventos.map(({ admin, ...evento }) => ({
        ...evento,
        // Sin administrador: lo aplicó el sistema a pedido de la empresa.
        responsable: admin?.nombre ?? 'La empresa',
      })),
    };
  }

  async suspender(id: string, adminId: string, motivo: string) {
    await this.prisma.$transaction(async (tx) => {
      // La condición sobre el estado evita suspender dos veces en paralelo.
      const { count } = await tx.negocio.updateMany({
        where: { id, estado: 'ACTIVO' },
        data: { estado: 'SUSPENDIDO' },
      });
      if (!count) throw await this.conflicto(tx, id, 'suspender');
      await tx.eventoEmpresa.create({
        data: { negocioId: id, adminId, tipo: 'SUSPENSION', motivo },
      });
    });
    return this.detalle(id);
  }

  async reactivar(id: string, adminId: string) {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.negocio.updateMany({
        where: { id, estado: 'SUSPENDIDO' },
        data: { estado: 'ACTIVO' },
      });
      if (!count) throw await this.conflicto(tx, id, 'reactivar');
      await tx.eventoEmpresa.create({
        data: { negocioId: id, adminId, tipo: 'REACTIVACION' },
      });
    });
    return this.detalle(id);
  }

  // Activa el plan que pidió la empresa o le asigna otro. Los límites nuevos
  // rigen desde el próximo pedido: el control de plan lee la suscripción cada vez.
  async cambiarPlan(id: string, adminId: string, codigo: string) {
    await this.prisma.$transaction(async (tx) => {
      const plan = await tx.plan.findUnique({
        where: { codigo },
        select: { id: true, nombre: true, activo: true, orden: true },
      });
      if (!plan?.activo) throw new NotFoundException('Ese plan no existe');
      const suscripcion = await tx.suscripcion.findUnique({
        where: { negocioId: id },
        select: {
          planId: true,
          plan: { select: { nombre: true, orden: true } },
        },
      });
      if (!suscripcion) throw noEncontrada();
      if (suscripcion.planId === plan.id) {
        throw new ConflictException('La empresa ya tiene ese plan');
      }
      await tx.suscripcion.update({
        where: { negocioId: id },
        // Cualquier pedido pendiente (de subir o de bajar) queda resuelto con
        // este cambio.
        data: {
          planId: plan.id,
          planSolicitadoId: null,
          solicitadoEn: null,
          planBajaId: null,
          bajaAplicaEn: null,
          bajaConservaUsuarios: Prisma.DbNull,
          bajaConservaSucursales: Prisma.DbNull,
        },
      });
      // Al subir vuelve lo que había desactivado una baja (HU-01-42).
      if (plan.orden > suscripcion.plan.orden) {
        await this.bajas.recuperar(tx, id);
      }
      await tx.eventoEmpresa.create({
        data: {
          negocioId: id,
          adminId,
          tipo: 'CAMBIO_PLAN',
          planAnteriorId: suscripcion.planId,
          planNuevoId: plan.id,
        },
      });
      await publicarAviso(tx, id, {
        tipo: 'PLAN_CAMBIADO',
        titulo: `Tu empresa ya tiene el plan ${plan.nombre}`,
        mensaje: `StockAI cambió el plan ${suscripcion.plan.nombre} por el ${plan.nombre}. Los límites y funciones nuevos ya rigen.`,
      });
    });
    return this.detalle(id);
  }

  private async conflicto(
    tx: Prisma.TransactionClient,
    id: string,
    accion: 'suspender' | 'reactivar',
  ) {
    const empresa = await tx.negocio.findUnique({
      where: { id },
      select: { estado: true },
    });
    if (!empresa) return noEncontrada();
    const mensajes = {
      ACTIVO: 'La empresa ya está activa',
      SUSPENDIDO: 'La empresa ya está suspendida',
      BAJA: `La empresa está dada de baja: no se puede ${accion}`,
    };
    return new ConflictException(mensajes[empresa.estado]);
  }

  // Último ingreso de cualquier usuario de cada empresa.
  private async ultimosAccesos(ids: string[]) {
    if (!ids.length) return new Map<string, Date | null>();
    const filas = await this.prisma.usuario.groupBy({
      by: ['negocioId'],
      where: { negocioId: { in: ids } },
      _max: { ultimoAcceso: true },
    });
    return new Map(
      filas.map((fila) => [fila.negocioId as string, fila._max.ultimoAcceso]),
    );
  }

  private aFila(
    { suscripcion, _count, ...empresa }: FilaListado,
    ultimoAcceso: Date | null,
  ) {
    return {
      ...empresa,
      plan: suscripcion?.plan ?? null,
      planSolicitado: suscripcion?.planSolicitado ?? null,
      solicitadoEn: suscripcion?.solicitadoEn ?? null,
      usuarios: _count.usuarios,
      ultimoAcceso,
    };
  }
}
