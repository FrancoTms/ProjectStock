import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  nombreCompleto,
  registrarActividad,
} from '../auditoria/registrar-actividad.js';
import { publicarAviso } from '../avisos/publicar-aviso.js';
import { Prisma } from '../generated/prisma/client.js';
import { ROLES_DE_SISTEMA } from '../permisos/catalogo.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { BajarPlanDto } from './dto/bajar-plan.dto.js';
import { FUNCIONES, type Funcion } from './funciones.js';
import { inicioDelMesSiguiente } from './inicio-de-mes.js';

const DATOS_PLAN = {
  id: true,
  codigo: true,
  nombre: true,
  precioMensual: true,
  orden: true,
  maxUsuarios: true,
  maxAdministradores: true,
  maxSucursales: true,
  funciones: true,
} satisfies Prisma.PlanSelect;

type DatosPlan = Prisma.PlanGetPayload<{ select: typeof DATOS_PLAN }>;

const funcionDeRol = new Map(
  ROLES_DE_SISTEMA.map((rol) => [rol.clave, rol.funcion]),
);

// Cada cuánto se buscan bajas que ya tienen que aplicarse.
const INTERVALO = 15 * 60_000;

const incluye = (plan: DatosPlan, funcion: Funcion) =>
  (plan.funciones as string[]).includes(funcion);

// Lugar que queda para cuentas o sucursales además de la del Dueño o la
// principal. null = sin límite.
const lugar = (maximo: number | null) =>
  maximo === null ? null : Math.max(0, maximo - 1);

// Baja a un plan inferior (HU-01-42). Se pide ahora y se aplica al terminar el
// período: las cuentas que no entran se desactivan (no se borran) y las
// sucursales de más quedan solo para consulta. Al volver a un plan superior
// se recupera lo desactivado (recuperar()).
@Injectable()
export class BajaPlanService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BajaPlanService.name);
  private temporizador?: ReturnType<typeof setInterval>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  onModuleInit() {
    // En los tests se llama a aplicarVencidas() a mano.
    if (this.config.get<string>('NODE_ENV') === 'test') return;
    const revisar = () =>
      this.aplicarVencidas().catch((error: unknown) =>
        this.logger.error('No se pudieron aplicar las bajas de plan', error),
      );
    void revisar();
    this.temporizador = setInterval(revisar, INTERVALO);
    this.temporizador.unref();
  }

  onModuleDestroy() {
    clearInterval(this.temporizador);
  }

  // Lo que pasaría con la baja, para mostrarlo antes de confirmar.
  async vistaPrevia(negocioId: string, codigo: string) {
    const { actual, destino, aplicaEn } = await this.validar(negocioId, codigo);
    const [usuarios, sucursales, enTransito] = await Promise.all([
      this.prisma.deEmpresa(negocioId).usuario.findMany({
        where: { activo: true, rol: { clave: { not: 'DUENO' } } },
        orderBy: { nombre: 'asc' },
        select: {
          id: true,
          nombre: true,
          apellido: true,
          email: true,
          esCompartida: true,
          rol: { select: { nombre: true, esAdministrador: true } },
        },
      }),
      this.prisma.deEmpresa(negocioId).sucursal.findMany({
        where: { activa: true, soloConsulta: false },
        orderBy: [{ esPrincipal: 'desc' }, { nombre: 'asc' }],
        select: { id: true, nombre: true, esPrincipal: true },
      }),
      this.prisma
        .deEmpresa(negocioId)
        .transferencia.count({ where: { estado: 'EN_TRANSITO' } }),
    ]);
    return {
      plan: {
        codigo: destino.codigo,
        nombre: destino.nombre,
        precioMensual: destino.precioMensual,
      },
      aplicaEn,
      funcionesQuePierde: (actual.funciones as Funcion[])
        .filter((funcion) => !incluye(destino, funcion))
        .map((funcion) => FUNCIONES[funcion]),
      // Conviene cerrarlas antes: después, solo se pueden recibir o cancelar en las
      // sucursales que siguen operando.
      transferenciasEnTransito: incluye(destino, 'TRANSFERENCIAS')
        ? 0
        : enTransito,
      // Sin cuentas individuales, el empleado que se conserve pasa a ser la
      // cuenta compartida del personal.
      cuentaCompartida: !incluye(destino, 'CUENTAS_INDIVIDUALES'),
      usuarios: {
        lista: usuarios,
        lugar: lugar(destino.maxUsuarios),
        lugarAdministradores: lugar(destino.maxAdministradores),
      },
      sucursales: {
        principal: sucursales.find((s) => s.esPrincipal) ?? null,
        otras: sucursales.filter((s) => !s.esPrincipal),
        lugar: lugar(destino.maxSucursales),
      },
    };
  }

  async programar(negocioId: string, dto: BajarPlanDto) {
    const { destino, aplicaEn } = await this.validar(negocioId, dto.plan);
    const usuarios = [...new Set(dto.usuarios ?? [])];
    const sucursales = [...new Set(dto.sucursales ?? [])];
    const db = this.prisma.deEmpresa(negocioId);

    const elegidos = await db.usuario.findMany({
      where: {
        id: { in: usuarios },
        activo: true,
        rol: { clave: { not: 'DUENO' } },
      },
      select: { rol: { select: { esAdministrador: true } } },
    });
    if (elegidos.length !== usuarios.length) {
      throw new BadRequestException('Elegí cuentas activas de tu empresa');
    }
    const maxUsuarios = lugar(destino.maxUsuarios);
    if (maxUsuarios !== null && usuarios.length > maxUsuarios) {
      throw new BadRequestException(
        `El plan ${destino.nombre} permite conservar ${maxUsuarios} ${maxUsuarios === 1 ? 'cuenta' : 'cuentas'} además de la tuya`,
      );
    }
    const maxAdmins = lugar(destino.maxAdministradores);
    const admins = elegidos.filter((u) => u.rol?.esAdministrador).length;
    if (maxAdmins !== null && admins > maxAdmins) {
      throw new BadRequestException(
        maxAdmins === 0
          ? `En el plan ${destino.nombre} el único administrador sos vos`
          : `El plan ${destino.nombre} permite ${maxAdmins} ${maxAdmins === 1 ? 'administrador' : 'administradores'} además de vos`,
      );
    }

    const validas = await db.sucursal.count({
      where: {
        id: { in: sucursales },
        activa: true,
        soloConsulta: false,
        esPrincipal: false,
      },
    });
    if (validas !== sucursales.length) {
      throw new BadRequestException('Elegí sucursales activas de tu empresa');
    }
    const maxSucursales = lugar(destino.maxSucursales);
    if (maxSucursales !== null && sucursales.length > maxSucursales) {
      throw new BadRequestException(
        maxSucursales === 0
          ? `El plan ${destino.nombre} incluye solo la sucursal principal`
          : `El plan ${destino.nombre} permite ${maxSucursales} ${maxSucursales === 1 ? 'sucursal' : 'sucursales'} además de la principal`,
      );
    }

    await this.prisma.suscripcion.update({
      where: { negocioId },
      data: {
        planBajaId: destino.id,
        bajaAplicaEn: aplicaEn ?? new Date(),
        bajaConservaUsuarios: usuarios,
        bajaConservaSucursales: sucursales,
        // Pedir bajar deja sin efecto un pedido de subir.
        planSolicitadoId: null,
        solicitadoEn: null,
      },
    });
    if (!aplicaEn) await this.aplicar(negocioId);
  }

  async cancelar(negocioId: string) {
    const { count } = await this.prisma.suscripcion.updateMany({
      where: { negocioId, planBajaId: { not: null } },
      data: SIN_BAJA,
    });
    if (!count) throw new ConflictException('No tenés ninguna baja de plan');
  }

  // Al subir el límite de sucursales de un plan (HU-01-45): vuelven a operar las
  // que habían quedado solo para consulta, porque la empresa no puede reactivarlas.
  // Las cuentas desactivadas no: esas las reactiva el Dueño si las necesita.
  async recuperarSucursalesDelPlan(planId: string) {
    const empresas = await this.prisma.suscripcion.findMany({
      where: {
        planId,
        negocio: { sucursales: { some: { soloConsulta: true } } },
      },
      select: { negocioId: true },
    });
    for (const { negocioId } of empresas) {
      try {
        await this.recuperarSucursales(negocioId);
      } catch (error) {
        // Que una empresa falle no deja afuera a las demás.
        this.logger.error(
          `No se pudieron recuperar las sucursales de la empresa ${negocioId}`,
          error,
        );
      }
    }
  }

  private recuperarSucursales(negocioId: string) {
    return this.prisma.$transaction(async (tx) => {
      // Mismo bloqueo que conCupo(): no se cruza con un alta de sucursal.
      await tx.$queryRaw`SELECT id FROM suscripciones WHERE negocio_id = ${negocioId} FOR UPDATE`;
      const { plan } = await tx.suscripcion.findUniqueOrThrow({
        where: { negocioId },
        select: { plan: { select: { maxSucursales: true } } },
      });
      const operables = await tx.sucursal.count({
        where: { negocioId, activa: true, soloConsulta: false },
      });
      const vuelven = await tx.sucursal.findMany({
        where: { negocioId, soloConsulta: true },
        orderBy: { creadoEn: 'asc' },
        // undefined = todas.
        take:
          plan.maxSucursales === null
            ? undefined
            : Math.max(0, plan.maxSucursales - operables),
        select: { id: true },
      });
      await tx.sucursal.updateMany({
        where: { id: { in: vuelven.map((s) => s.id) } },
        data: { soloConsulta: false },
      });
    });
  }

  // Aplica las bajas cuyo período ya terminó. La llama el temporizador.
  async aplicarVencidas(ahora = new Date()) {
    const pendientes = await this.prisma.suscripcion.findMany({
      where: { planBajaId: { not: null }, bajaAplicaEn: { lte: ahora } },
      select: { negocioId: true },
    });
    for (const { negocioId } of pendientes) {
      await this.aplicar(negocioId);
    }
    return pendientes.length;
  }

  // Al pasar a un plan superior: vuelven las cuentas desactivadas por una baja
  // y las sucursales que quedaron solo para consulta, mientras entren. Devuelve
  // los nombres de lo que volvió.
  async recuperar(tx: Prisma.TransactionClient, negocioId: string) {
    const { plan } = await tx.suscripcion.findUniqueOrThrow({
      where: { negocioId },
      select: { plan: { select: DATOS_PLAN } },
    });
    const [usuarios, administradores, desactivados] = await Promise.all([
      tx.usuario.count({ where: { negocioId, activo: true } }),
      tx.usuario.count({
        where: { negocioId, activo: true, rol: { esAdministrador: true } },
      }),
      tx.usuario.findMany({
        where: { negocioId, desactivadoPorPlan: true },
        orderBy: { creadoEn: 'asc' },
        select: {
          id: true,
          nombre: true,
          apellido: true,
          rol: { select: { esAdministrador: true } },
        },
      }),
    ]);
    let libres =
      plan.maxUsuarios === null ? Infinity : plan.maxUsuarios - usuarios;
    let adminsLibres =
      plan.maxAdministradores === null
        ? Infinity
        : plan.maxAdministradores - administradores;
    const vuelven: typeof desactivados = [];
    for (const usuario of desactivados) {
      const esAdmin = usuario.rol?.esAdministrador ?? false;
      if (libres < 1 || (esAdmin && adminsLibres < 1)) continue;
      vuelven.push(usuario);
      libres--;
      if (esAdmin) adminsLibres--;
    }
    if (vuelven.length) {
      await tx.usuario.updateMany({
        where: { id: { in: vuelven.map((u) => u.id) } },
        data: { activo: true, desactivadoPorPlan: false },
      });
    }

    const [operables, enConsulta] = await Promise.all([
      tx.sucursal.count({
        where: { negocioId, activa: true, soloConsulta: false },
      }),
      tx.sucursal.findMany({
        where: { negocioId, soloConsulta: true },
        orderBy: { creadoEn: 'asc' },
        select: { id: true, nombre: true },
      }),
    ]);
    const lugarSucursales =
      plan.maxSucursales === null ? Infinity : plan.maxSucursales - operables;
    const sucursales = enConsulta.slice(0, Math.max(0, lugarSucursales));
    if (sucursales.length) {
      await tx.sucursal.updateMany({
        where: { id: { in: sucursales.map((s) => s.id) } },
        data: { soloConsulta: false },
      });
    }
    return {
      usuarios: vuelven.map(nombreCompleto),
      sucursales: sucursales.map((s) => s.nombre),
    };
  }

  private async aplicar(negocioId: string) {
    await this.prisma.$transaction(async (tx) => {
      // Mismo bloqueo que conCupo(): si a la vez se transfiere la titularidad, no se
      // desactiva al Dueño nuevo (HU-01-32).
      await tx.$queryRaw`SELECT id FROM suscripciones WHERE negocio_id = ${negocioId} FOR UPDATE`;
      const suscripcion = await tx.suscripcion.findUnique({
        where: { negocioId },
        select: {
          planId: true,
          plan: { select: { nombre: true } },
          bajaAplicaEn: true,
          bajaConservaUsuarios: true,
          bajaConservaSucursales: true,
          planBaja: { select: DATOS_PLAN },
        },
      });
      // Se canceló o ya se aplicó en el medio.
      if (!suscripcion?.planBaja || !suscripcion.bajaAplicaEn) return;
      if (suscripcion.bajaAplicaEn > new Date()) return;
      const destino = suscripcion.planBaja;
      const conservaUsuarios = (suscripcion.bajaConservaUsuarios ??
        []) as string[];
      const conservaSucursales = (suscripcion.bajaConservaSucursales ??
        []) as string[];

      // Las cuentas que no se conservan: el Dueño nunca se desactiva.
      const salen = await tx.usuario.findMany({
        where: {
          negocioId,
          activo: true,
          id: { notIn: conservaUsuarios },
          rol: { clave: { not: 'DUENO' } },
        },
        select: { id: true, nombre: true, apellido: true },
      });
      const idsSalen = salen.map((u) => u.id);
      if (idsSalen.length) {
        await tx.sesion.deleteMany({ where: { usuarioId: { in: idsSalen } } });
        await tx.usuario.updateMany({
          where: { id: { in: idsSalen } },
          data: { activo: false, desactivadoPorPlan: true },
        });
      }

      await this.adaptarCuentas(tx, negocioId, destino, conservaUsuarios);

      const enConsulta = await tx.sucursal.findMany({
        where: {
          negocioId,
          activa: true,
          esPrincipal: false,
          soloConsulta: false,
          id: { notIn: conservaSucursales },
        },
        select: { id: true, nombre: true },
      });
      await tx.sucursal.updateMany({
        where: { id: { in: enConsulta.map((s) => s.id) } },
        data: { soloConsulta: true },
      });

      await tx.suscripcion.update({
        where: { negocioId },
        data: {
          planId: destino.id,
          precioMensual: destino.precioMensual,
          ...SIN_BAJA,
        },
      });
      await tx.eventoEmpresa.create({
        data: {
          negocioId,
          tipo: 'CAMBIO_PLAN',
          motivo: 'Baja de plan pedida por la empresa',
          planAnteriorId: suscripcion.planId,
          planNuevoId: destino.id,
        },
      });
      await publicarAviso(tx, negocioId, {
        tipo: 'PLAN_CAMBIADO',
        titulo: `Tu empresa ya tiene el plan ${destino.nombre}`,
        mensaje:
          'Se aplicó la baja de plan que pediste. Las cuentas y sucursales que no conservaste no se borraron.',
      });
      await registrarActividad(tx, negocioId, {
        accion: 'plan.cambiar',
        usuarioId: null,
        antes: { plan: suscripcion.plan.nombre },
        despues: {
          plan: destino.nombre,
          cuentasDesactivadas: salen.map(nombreCompleto),
          sucursalesSoloConsulta: enConsulta.map((s) => s.nombre),
        },
      });
    });
    this.logger.log(`Baja de plan aplicada a la empresa ${negocioId}`);
  }

  // Las cuentas que siguen tienen que ser válidas en el plan nuevo: sin cuentas
  // individuales, el empleado pasa a ser la cuenta compartida, y los roles que
  // el plan no incluye (Encargado, personalizados) pasan al de sistema.
  private async adaptarCuentas(
    tx: Prisma.TransactionClient,
    negocioId: string,
    destino: DatosPlan,
    ids: string[],
  ) {
    if (!ids.length) return;
    const [cuentas, roles, principal] = await Promise.all([
      tx.usuario.findMany({
        where: { negocioId, id: { in: ids }, activo: true },
        select: {
          id: true,
          rol: { select: { clave: true, esAdministrador: true } },
        },
      }),
      tx.rol.findMany({
        where: { negocioId, clave: { in: ['ADMINISTRADOR', 'EMPLEADO'] } },
        select: { id: true, clave: true },
      }),
      tx.sucursal.findFirst({
        where: { negocioId, esPrincipal: true },
        select: { id: true },
      }),
    ]);
    const rolDe = (clave: string) => roles.find((r) => r.clave === clave)?.id;
    for (const cuenta of cuentas) {
      const esAdmin = cuenta.rol?.esAdministrador ?? false;
      const funcion = cuenta.rol?.clave
        ? funcionDeRol.get(cuenta.rol.clave as never)
        : 'ROLES_PERSONALIZADOS';
      const rolValido = !funcion || incluye(destino, funcion);
      const nuevoRol = rolValido
        ? undefined
        : rolDe(esAdmin ? 'ADMINISTRADOR' : 'EMPLEADO');
      const compartida = !esAdmin && !incluye(destino, 'CUENTAS_INDIVIDUALES');
      await tx.usuario.update({
        where: { id: cuenta.id },
        data: {
          ...(nuevoRol && { rolId: nuevoRol }),
          ...(compartida && { esCompartida: true, passwordInicial: false }),
        },
      });
      // Que pueda seguir operando en la principal.
      if (!esAdmin && principal) {
        await tx.usuarioSucursal.upsert({
          where: {
            usuarioId_sucursalId: {
              usuarioId: cuenta.id,
              sucursalId: principal.id,
            },
          },
          create: { usuarioId: cuenta.id, sucursalId: principal.id, negocioId },
          update: {},
        });
      }
    }
  }

  private async validar(negocioId: string, codigo: string) {
    const [destino, suscripcion, negocio] = await Promise.all([
      this.prisma.plan.findFirst({
        where: { codigo, activo: true },
        select: DATOS_PLAN,
      }),
      this.prisma.suscripcion.findUniqueOrThrow({
        where: { negocioId },
        select: { venceEn: true, plan: { select: DATOS_PLAN } },
      }),
      this.prisma.negocio.findUniqueOrThrow({
        where: { id: negocioId },
        select: { zonaHoraria: true },
      }),
    ]);
    if (!destino) throw new BadRequestException('Ese plan no existe');
    if (destino.orden >= suscripcion.plan.orden) {
      throw new BadRequestException(
        `El plan ${destino.nombre} no es inferior a tu plan ${suscripcion.plan.nombre}`,
      );
    }
    // Al terminar el período pagado; null = ya terminó (HU-01-43) y se aplica en
    // el momento. Sin vencimiento cargado, a fin de mes.
    const { venceEn } = suscripcion;
    let aplicaEn: Date | null = venceEn;
    if (!venceEn) aplicaEn = inicioDelMesSiguiente(negocio.zonaHoraria);
    else if (venceEn <= new Date()) aplicaEn = null;
    return { actual: suscripcion.plan, destino, aplicaEn };
  }
}

const SIN_BAJA = {
  planBajaId: null,
  bajaAplicaEn: null,
  bajaConservaUsuarios: Prisma.DbNull,
  bajaConservaSucursales: Prisma.DbNull,
} satisfies Prisma.SuscripcionUncheckedUpdateInput;
