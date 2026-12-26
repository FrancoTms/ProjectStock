import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { registrarActividad } from '../../auditoria/registrar-actividad.js';
import { avisarSeguridad, publicarAviso } from '../../avisos/publicar-aviso.js';
import {
  DIAS_PARA_REVERTIR,
  reversibleHasta,
  sePuedeRevertir,
} from '../../empresas/baja/plazo.js';
import { Prisma } from '../../generated/prisma/client.js';
import { BajaPlanService } from '../../planes/baja-plan.service.js';
import {
  fechaLocal,
  finDelDia,
  sumarDias,
  sumarUnMes,
  vencimientoDe,
} from '../../planes/vencimiento.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { ListarEmpresasDto } from './dto/listar-empresas.dto.js';
import type { RegistrarPagoDto } from './dto/registrar-pago.dto.js';

const PLAN = { select: { codigo: true, nombre: true } } as const;

// Un pago más largo que esto es casi seguro un error al escribir la fecha.
const DIAS_MAXIMOS = 2 * 366;

const DATOS_LISTADO = {
  id: true,
  nombre: true,
  razonSocial: true,
  cuit: true,
  estado: true,
  creadoEn: true,
  // El panel muestra los vencimientos con la fecha de la empresa.
  zonaHoraria: true,
  suscripcion: {
    select: {
      // El precio del plan es el que se ofrece hoy; el de la suscripción, el que
      // paga la empresa hasta que renueve (HU-01-45).
      plan: { select: { codigo: true, nombre: true, precioMensual: true } },
      precioMensual: true,
      planSolicitado: PLAN,
      solicitadoEn: true,
      venceEn: true,
    },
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
        bajaEn: true,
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
        // Alta asistida: a quién se invitó como Dueño (HU-01-37).
        invitaciones: {
          where: { rol: { clave: 'DUENO' }, estado: 'PENDIENTE' },
          select: { email: true, enviadaEn: true, expiraEn: true },
          orderBy: { enviadaEn: 'desc' },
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
            venceEn: true,
          },
        },
      },
    });
    if (!empresa) throw noEncontrada();
    const accesos = await this.ultimosAccesos([id]);
    const {
      usuarios,
      invitaciones,
      eventos,
      email,
      telefono,
      bajaEn,
      ...datos
    } = empresa;
    const fila = this.aFila(datos, accesos.get(id) ?? null);
    return {
      ...fila,
      proximoVencimiento: this.proximoVencimiento(
        fila.vencimiento,
        empresa.zonaHoraria,
      ),
      email,
      telefono,
      // null = no está de baja (HU-01-33).
      baja: bajaEn && {
        desde: bajaEn,
        reversibleHasta: reversibleHasta(bajaEn, empresa.zonaHoraria),
        sePuedeRevertir: sePuedeRevertir(bajaEn, empresa.zonaHoraria),
      },
      dueno: usuarios[0] ?? null,
      invitacionDueno: invitaciones[0] ?? null,
      sucursales: datos._count.sucursales,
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

  // La baja la pide el Dueño desde su cuenta y se puede volver atrás por unos días
  // (HU-01-33). Los datos no se tocaron: la empresa vuelve como estaba.
  async revertirBaja(id: string, adminId: string) {
    await this.prisma.$transaction(async (tx) => {
      const empresa = await tx.negocio.findUnique({
        where: { id },
        select: {
          nombre: true,
          bajaEn: true,
          zonaHoraria: true,
          usuarios: {
            where: { rol: { clave: 'DUENO' } },
            select: { id: true },
          },
        },
      });
      if (!empresa) throw noEncontrada();
      const { nombre, bajaEn, zonaHoraria, usuarios } = empresa;
      if (!bajaEn) {
        throw new ConflictException('La empresa no está dada de baja');
      }
      if (!sePuedeRevertir(bajaEn, zonaHoraria)) {
        throw new ConflictException(
          `Ya pasaron los ${DIAS_PARA_REVERTIR} días para revertir la baja`,
        );
      }
      // La condición evita revertirla dos veces en paralelo.
      const { count } = await tx.negocio.updateMany({
        where: { id, estado: 'BAJA', bajaEn },
        data: { estado: 'ACTIVO', bajaEn: null },
      });
      if (!count) {
        throw new ConflictException('La empresa no está dada de baja');
      }
      await tx.eventoEmpresa.create({
        data: { negocioId: id, adminId, tipo: 'BAJA_REVERTIDA' },
      });
      await registrarActividad(tx, id, {
        accion: 'empresa.revertir_baja',
        usuarioId: null,
        entidadId: id,
        entidad: nombre,
      });
      for (const dueno of usuarios) {
        await avisarSeguridad(tx, dueno.id, {
          titulo: `${nombre} volvió a estar activa`,
          mensaje:
            'StockAI revirtió la baja de tu empresa. Todas las cuentas pueden volver a ingresar y los datos están como los dejaste.',
        });
      }
    });
    return this.detalle(id);
  }

  // Activa el plan que pidió la empresa o le asigna otro. Los límites nuevos
  // rigen desde el próximo pedido: el control de plan lee la suscripción cada vez.
  async cambiarPlan(id: string, adminId: string, codigo: string) {
    await this.prisma.$transaction(async (tx) => {
      const plan = await tx.plan.findUnique({
        where: { codigo },
        select: {
          id: true,
          nombre: true,
          activo: true,
          orden: true,
          precioMensual: true,
        },
      });
      const suscripcion = await tx.suscripcion.findUnique({
        where: { negocioId: id },
        select: {
          planId: true,
          planSolicitadoId: true,
          plan: { select: { nombre: true, orden: true } },
        },
      });
      if (!suscripcion) throw noEncontrada();
      // Uno que se dejó de ofrecer solo se activa si la empresa ya lo había pedido.
      if (!plan?.activo && plan?.id !== suscripcion.planSolicitadoId) {
        throw new NotFoundException('Ese plan no existe');
      }
      if (suscripcion.planId === plan.id) {
        throw new ConflictException('La empresa ya tiene ese plan');
      }
      await tx.suscripcion.update({
        where: { negocioId: id },
        // Cualquier pedido pendiente (de subir o de bajar) queda resuelto con
        // este cambio.
        data: {
          planId: plan.id,
          precioMensual: plan.precioMensual,
          planSolicitadoId: null,
          solicitadoEn: null,
          planBajaId: null,
          bajaAplicaEn: null,
          bajaConservaUsuarios: Prisma.DbNull,
          bajaConservaSucursales: Prisma.DbNull,
        },
      });
      // Al subir vuelve lo que había desactivado una baja (HU-01-42).
      const vuelve =
        plan.orden > suscripcion.plan.orden
          ? await this.bajas.recuperar(tx, id)
          : null;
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
      await registrarActividad(tx, id, {
        accion: 'plan.cambiar',
        usuarioId: null,
        antes: { plan: suscripcion.plan.nombre },
        despues: {
          plan: plan.nombre,
          cuentasReactivadas: vuelve?.usuarios,
          sucursalesRecuperadas: vuelve?.sucursales,
        },
      });
    });
    return this.detalle(id);
  }

  // El cobro es por fuera del sistema (HU-01-44 lo suma): StockAI registra hasta
  // cuándo quedó pago el plan y el servicio vuelve en el siguiente pedido de la
  // empresa. Registrarlo de nuevo con otra fecha corrige un error. Si la fecha se
  // extiende es una renovación, y desde ahí paga el precio actual del plan (HU-01-45).
  async registrarPago(
    id: string,
    adminId: string,
    { hasta, detalle }: RegistrarPagoDto,
  ) {
    await this.prisma.$transaction(async (tx) => {
      const suscripcion = await tx.suscripcion.findUnique({
        where: { negocioId: id },
        select: {
          venceEn: true,
          bajaAplicaEn: true,
          plan: { select: { nombre: true, precioMensual: true } },
          negocio: { select: { estado: true, zonaHoraria: true } },
        },
      });
      if (!suscripcion) throw noEncontrada();
      const { bajaAplicaEn, plan, negocio } = suscripcion;
      if (negocio.estado === 'BAJA') {
        throw new ConflictException(
          'La empresa está dada de baja: no se puede registrar un pago',
        );
      }
      const hoy = fechaLocal(new Date(), negocio.zonaHoraria);
      if (hasta < hoy) {
        throw new BadRequestException('La fecha no puede ser anterior a hoy');
      }
      if (hasta > sumarDias(hoy, DIAS_MAXIMOS)) {
        throw new BadRequestException(
          'La fecha no puede superar los dos años desde hoy',
        );
      }
      const venceEn = finDelDia(hasta, negocio.zonaHoraria);
      if (suscripcion.venceEn?.getTime() === venceEn.getTime()) {
        throw new ConflictException('El plan ya está pago hasta esa fecha');
      }
      const renueva = !suscripcion.venceEn || venceEn > suscripcion.venceEn;
      // La condición evita que dos pagos a la vez se pisen sin que se note.
      const { count } = await tx.suscripcion.updateMany({
        where: { negocioId: id, venceEn: suscripcion.venceEn },
        data: {
          venceEn,
          avisoVencimiento: null,
          ...(renueva && { precioMensual: plan.precioMensual }),
          // Una baja programada sigue siendo para el fin del período anterior;
          // solo se adelanta si la fecha se corrigió para antes.
          ...(bajaAplicaEn &&
            bajaAplicaEn > venceEn && { bajaAplicaEn: venceEn }),
        },
      });
      if (!count) {
        throw new ConflictException(
          'Se registró otro pago recién. Revisá el vencimiento y probá de nuevo.',
        );
      }
      await tx.eventoEmpresa.create({
        data: {
          negocioId: id,
          adminId,
          tipo: 'PAGO',
          motivo: detalle ?? null,
          venceEn,
        },
      });
      const fecha = new Intl.DateTimeFormat('es-AR', {
        dateStyle: 'short',
        timeZone: negocio.zonaHoraria,
      }).format(venceEn);
      await publicarAviso(tx, id, {
        tipo: 'PLAN_VENCIMIENTO',
        titulo: 'Registramos tu pago',
        mensaje: `Tu plan ${plan.nombre} está pago hasta el ${fecha}.`,
      });
    });
    return this.detalle(id);
  }

  // Fecha sugerida para el próximo pago: un mes más. Si ya no tenía servicio, se
  // cuenta desde hoy.
  private proximoVencimiento(
    { situacion, venceEn }: ReturnType<typeof vencimientoDe>,
    zonaHoraria: string,
  ) {
    const desde = venceEn && situacion !== 'VENCIDO' ? venceEn : new Date();
    return sumarUnMes(fechaLocal(desde, zonaHoraria));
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
      PENDIENTE: `La empresa está pendiente de activación: no se puede ${accion}`,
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
      precioMensual: suscripcion?.precioMensual ?? null,
      planSolicitado: suscripcion?.planSolicitado ?? null,
      solicitadoEn: suscripcion?.solicitadoEn ?? null,
      vencimiento: vencimientoDe(
        suscripcion?.venceEn ?? null,
        empresa.zonaHoraria,
      ),
      usuarios: _count.usuarios,
      ultimoAcceso,
    };
  }
}
