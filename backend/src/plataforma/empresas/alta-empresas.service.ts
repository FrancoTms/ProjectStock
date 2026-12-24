import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { registrarActividad } from '../../auditoria/registrar-actividad.js';
import { crearToken } from '../../auth/token-enlace.js';
import { CorreoService } from '../../correo/correo.service.js';
import { Prisma } from '../../generated/prisma/client.js';
import {
  enlaceInvitacion,
  envio,
  TEXTO_VALIDEZ,
} from '../../invitaciones/envio.js';
import { prepararRolesDeSistema } from '../../permisos/roles-de-sistema.js';
import { ControlPlanService } from '../../planes/control-plan.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { AltaEmpresaDto } from './dto/alta-empresa.dto.js';
import { EmpresasPlataformaService } from './empresas-plataforma.service.js';

const yaActivada = () =>
  new ConflictException(
    'El dueño ya aceptó la invitación: la empresa está activada',
  );

// Alta asistida (HU-01-37): StockAI crea la empresa ya configurada e invita a su
// Dueño. Queda PENDIENTE hasta que acepta (AceptacionService la activa).
@Injectable()
export class AltaEmpresasService {
  private readonly logger = new Logger(AltaEmpresasService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly control: ControlPlanService,
    private readonly empresas: EmpresasPlataformaService,
    private readonly correo: CorreoService,
    private readonly config: ConfigService,
  ) {}

  async crear(
    adminId: string,
    { nombre, plan: codigo, email, sucursales }: AltaEmpresaDto,
  ) {
    await this.exigirCorreoDisponible(email);
    const plan = await this.prisma.plan.findFirst({
      where: { codigo, activo: true },
      select: {
        id: true,
        nombre: true,
        precioMensual: true,
        maxSucursales: true,
      },
    });
    if (!plan) throw new BadRequestException('Ese plan no existe');
    const maximo = plan.maxSucursales;
    if (maximo !== null && sucursales.length > maximo) {
      throw new BadRequestException(
        `El plan ${plan.nombre} permite hasta ${maximo} ${maximo === 1 ? 'sucursal' : 'sucursales'}`,
      );
    }

    const { token, tokenHash } = crearToken();
    // Todo o nada: si algo falla, no queda una empresa a medio crear.
    const id = await this.prisma
      .$transaction(async (tx) => {
        const negocio = await tx.negocio.create({
          data: {
            nombre,
            estado: 'PENDIENTE',
            suscripcion: {
              create: { planId: plan.id, precioMensual: plan.precioMensual },
            },
            sucursales: {
              create: sucursales.map((sucursal, i) => ({
                nombre: sucursal.nombre,
                direccion: sucursal.direccion,
                telefono: sucursal.telefono,
                esPrincipal: i === 0,
              })),
            },
          },
          select: { id: true },
        });
        const roles = await prepararRolesDeSistema(tx, negocio.id);
        await this.crearInvitacion(tx, {
          negocioId: negocio.id,
          rolId: roles.DUENO,
          email,
          tokenHash,
        });
        await tx.eventoEmpresa.create({
          data: {
            negocioId: negocio.id,
            adminId,
            tipo: 'ALTA',
            planNuevoId: plan.id,
          },
        });
        await registrarActividad(tx, negocio.id, {
          accion: 'empresa.crear',
          usuarioId: null,
          entidadId: negocio.id,
          entidad: nombre,
          despues: {
            nombre,
            plan: plan.nombre,
            sucursales: sucursales.map((s) => s.nombre),
          },
        });
        return negocio.id;
      })
      .catch((error: unknown) => {
        // El índice único (negocio, nombre) no distingue mayúsculas ni acentos.
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          throw new BadRequestException(
            'Hay dos sucursales con el mismo nombre',
          );
        }
        throw error;
      });
    return this.conCorreo(id, nombre, email, token);
  }

  // Manda un enlace nuevo y el anterior deja de funcionar. Con otro correo,
  // corrige a quién se invita.
  async invitarDueno(id: string, adminId: string, email: string) {
    const empresa = await this.prisma.negocio.findUnique({
      where: { id },
      select: { nombre: true, estado: true },
    });
    if (!empresa) throw new NotFoundException('No encontramos esa empresa');
    if (empresa.estado !== 'PENDIENTE') throw yaActivada();
    await this.exigirCorreoDisponible(email, id);

    const { token, tokenHash } = crearToken();
    // conCupo usa el mismo bloqueo que la aceptación: si el Dueño acepta en este
    // momento, una de las dos espera a la otra.
    await this.control.conCupo(id, [], async (tx) => {
      const { estado } = await tx.negocio.findFirstOrThrow({
        select: { estado: true },
      });
      if (estado !== 'PENDIENTE') throw yaActivada();
      const rol = await tx.rol.findFirstOrThrow({
        where: { clave: 'DUENO' },
        select: { id: true },
      });
      await tx.invitacion.updateMany({
        where: { rolId: rol.id, estado: { in: ['PENDIENTE', 'EXPIRADA'] } },
        data: { estado: 'REVOCADA' },
      });
      await this.crearInvitacion(tx, {
        negocioId: id,
        rolId: rol.id,
        email,
        tokenHash,
      });
      await tx.eventoEmpresa.create({
        data: { negocioId: id, adminId, tipo: 'INVITACION', motivo: email },
      });
    });
    return this.conCorreo(id, empresa.nombre, email, token);
  }

  private async crearInvitacion(
    tx: Prisma.TransactionClient,
    datos: {
      negocioId: string;
      rolId: string;
      email: string;
      tokenHash: string;
    },
  ) {
    const { negocioId } = datos;
    const { id: invitacionId } = await tx.invitacion.create({
      data: { ...datos, ...envio() },
      select: { id: true },
    });
    // El Dueño accede a todas; queda asignado a la principal, igual que cuando
    // crea la empresa por su cuenta.
    const { id: sucursalId } = await tx.sucursal.findFirstOrThrow({
      where: { negocioId, esPrincipal: true },
      select: { id: true },
    });
    await tx.invitacionSucursal.create({
      data: { invitacionId, sucursalId, negocioId },
    });
  }

  // Un correo pertenece a una sola empresa. Tampoco puede esperar en dos altas a
  // la vez: al aceptar una, la otra quedaría sin Dueño.
  private async exigirCorreoDisponible(email: string, exceptoId?: string) {
    const usuario = await this.prisma.usuario.findUnique({
      where: { email },
      select: { negocioId: true },
    });
    if (usuario?.negocioId) {
      throw new ConflictException('Ese correo ya pertenece a otra empresa');
    }
    const pendiente = await this.prisma.negocio.findFirst({
      where: {
        estado: 'PENDIENTE',
        ...(exceptoId && { id: { not: exceptoId } }),
        invitaciones: { some: { email, estado: 'PENDIENTE' } },
      },
      select: { nombre: true },
    });
    if (pendiente) {
      throw new ConflictException(
        `Ese correo ya está invitado como dueño de ${pendiente.nombre}, que está pendiente de activación`,
      );
    }
  }

  // Si el correo no sale, la empresa queda igual: el panel lo avisa y ofrece
  // reenviar la invitación, sin volver a cargar todo.
  private async conCorreo(
    id: string,
    empresa: string,
    email: string,
    token: string,
  ) {
    const correoEnviado = await this.correo
      .enviar({
        para: email,
        asunto: `${empresa} ya está lista en StockAI`,
        texto: [
          `Creamos ${empresa} en StockAI y te invitamos a entrar como Dueño.`,
          `Para activarla, entrá a este enlace:\n${enlaceInvitacion(this.config, token)}`,
          TEXTO_VALIDEZ,
          'Si no esperabas esta invitación, ignorá este correo.',
        ].join('\n\n'),
      })
      .then(() => true)
      .catch((error: unknown) => {
        this.logger.error('No se pudo enviar la invitación al dueño', error);
        return false;
      });
    return { ...(await this.empresas.detalle(id)), correoEnviado };
  }
}
