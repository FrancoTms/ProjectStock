import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { prepararRolesDeSistema } from '../permisos/roles-de-sistema.js';
import { vencimientoDe } from '../planes/vencimiento.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { formatearCuit } from './cuit.js';
import { CrearEmpresaDto } from './dto/crear-empresa.dto.js';
import { EditarEmpresaDto } from './dto/editar-empresa.dto.js';
import { EditarPreferenciasDto } from './dto/editar-preferencias.dto.js';
import { MENSAJE_LOGO_GRANDE, tipoDeImagen } from './logo.js';

// Toda empresa arranca con este plan. Uno superior queda solicitado hasta que
// StockAI lo active (HU-01-36).
const PLAN_INICIAL = 'BASICO';
const NOMBRE_SUCURSAL_PRINCIPAL = 'Casa central';
export const LOGO_MAXIMO = 1024 * 1024;

const RESUMEN_PLAN = { codigo: true, nombre: true } satisfies Prisma.PlanSelect;

const PREFERENCIAS = {
  moneda: true,
  zonaHoraria: true,
  stockNegativo: true,
} satisfies Prisma.NegocioSelect;

const DATOS_EMPRESA = {
  id: true,
  nombre: true,
  ...PREFERENCIAS,
  suscripcion: {
    select: {
      venceEn: true,
      plan: { select: RESUMEN_PLAN },
      planSolicitado: { select: RESUMEN_PLAN },
    },
  },
} satisfies Prisma.NegocioSelect;

// Con el estado del vencimiento, para el aviso de las pantallas (HU-01-43).
const aEmpresa = (
  empresa: Prisma.NegocioGetPayload<{ select: typeof DATOS_EMPRESA }>,
) => {
  if (!empresa.suscripcion) return { ...empresa, suscripcion: null };
  const { venceEn, ...suscripcion } = empresa.suscripcion;
  return {
    ...empresa,
    suscripcion: {
      ...suscripcion,
      vencimiento: vencimientoDe(venceEn, empresa.zonaHoraria),
    },
  };
};

// Lo que se ve y edita en Ajustes (HU-01-18).
const DATOS_AJUSTES = {
  nombre: true,
  razonSocial: true,
  cuit: true,
  condicionIva: true,
  email: true,
  telefono: true,
  logoTipo: true,
  actualizadoEn: true,
} satisfies Prisma.NegocioSelect;

const yaTieneEmpresa = () =>
  new ConflictException('Ya pertenecés a una empresa: no podés crear otra');

const correoSinVerificar = () =>
  new ForbiddenException({
    statusCode: 403,
    error: 'Forbidden',
    codigo: 'CORREO_SIN_VERIFICAR',
    message: 'Antes de crear tu empresa tenés que verificar tu correo',
  });

@Injectable()
export class EmpresasService {
  constructor(private readonly prisma: PrismaService) {}

  async crear(usuarioId: string, { nombre, plan }: CrearEmpresaDto) {
    const usuario = await this.prisma.usuario.findUniqueOrThrow({
      where: { id: usuarioId },
      select: { negocioId: true, emailVerificado: true },
    });
    if (usuario.negocioId) throw yaTieneEmpresa();
    if (!usuario.emailVerificado) throw correoSinVerificar();

    const [elegido, inicial] = await Promise.all([
      this.prisma.plan.findFirst({ where: { codigo: plan, activo: true } }),
      this.prisma.plan.findUniqueOrThrow({ where: { codigo: PLAN_INICIAL } }),
    ]);
    if (!elegido) {
      // Mismo mensaje que el registro.
      throw new BadRequestException('Ese plan no existe');
    }
    const solicitaSuperior = elegido.id !== inicial.id;

    // Todo o nada: si algo falla, no queda una empresa a medio crear.
    return this.prisma.$transaction(async (tx) => {
      const negocio = await tx.negocio.create({
        data: {
          nombre,
          sucursales: {
            create: { nombre: NOMBRE_SUCURSAL_PRINCIPAL, esPrincipal: true },
          },
          suscripcion: {
            create: {
              planId: inicial.id,
              planSolicitadoId: solicitaSuperior ? elegido.id : null,
              solicitadoEn: solicitaSuperior ? new Date() : null,
            },
          },
        },
        select: {
          id: true,
          sucursales: { select: { id: true } },
        },
      });
      // Dueño, Administrador, Encargado y Empleado (HU-01-07).
      const roles = await prepararRolesDeSistema(tx, negocio.id);

      // La condición negocioId: null se vuelve a evaluar dentro de la
      // transacción: si llegan dos pedidos a la vez, el segundo no encuentra la
      // fila y se deshace todo lo que creó.
      const { count } = await tx.usuario.updateMany({
        where: { id: usuarioId, negocioId: null },
        data: { negocioId: negocio.id, rolId: roles.DUENO },
      });
      if (count === 0) throw yaTieneEmpresa();

      await tx.usuarioSucursal.create({
        data: {
          usuarioId,
          sucursalId: negocio.sucursales[0].id,
          negocioId: negocio.id,
        },
      });

      return aEmpresa(
        await tx.negocio.findUniqueOrThrow({
          where: { id: negocio.id },
          select: DATOS_EMPRESA,
        }),
      );
    });
  }

  // La empresa del usuario, o null si todavía no tiene.
  async actual(negocioId: string | null) {
    if (!negocioId) return { empresa: null };
    const empresa = await this.prisma.negocio.findUnique({
      where: { id: negocioId },
      select: DATOS_EMPRESA,
    });
    return { empresa: empresa && aEmpresa(empresa) };
  }

  async datos(negocioId: string) {
    const { logoTipo, ...datos } = await this.prisma.negocio.findUniqueOrThrow({
      where: { id: negocioId },
      select: DATOS_AJUSTES,
    });
    return { ...datos, tieneLogo: logoTipo !== null };
  }

  async editar(negocioId: string, { cuit, ...dto }: EditarEmpresaDto) {
    await this.prisma.negocio.update({
      where: { id: negocioId },
      data: { ...dto, cuit: cuit ? formatearCuit(cuit) : cuit },
    });
    return this.datos(negocioId);
  }

  async preferencias(negocioId: string) {
    const [preferencias, tieneImportes] = await Promise.all([
      this.prisma.negocio.findUniqueOrThrow({
        where: { id: negocioId },
        select: PREFERENCIAS,
      }),
      this.tieneImportes(negocioId),
    ]);
    return { ...preferencias, monedaEditable: !tieneImportes };
  }

  async editarPreferencias(negocioId: string, dto: EditarPreferenciasDto) {
    if (dto.moneda) {
      const { moneda, monedaEditable } = await this.preferencias(negocioId);
      if (dto.moneda !== moneda && !monedaEditable) {
        throw new ConflictException(
          'No se puede cambiar la moneda: ya hay productos con precio u operaciones registradas',
        );
      }
    }
    await this.prisma.negocio.update({ where: { id: negocioId }, data: dto });
    return this.preferencias(negocioId);
  }

  // Si la empresa ya tiene productos con precio u operaciones, la moneda no se
  // puede cambiar: los importes guardados pasarían a leerse en otra.
  // PENDIENTE: todavía no hay tablas con importes. La historia que cree la
  // primera (productos, MOD-02) tiene que consultarla acá; lo recuerda un test.
  async tieneImportes(_negocioId: string): Promise<boolean> {
    return false;
  }

  async guardarLogo(negocioId: string, archivo: Buffer | undefined) {
    if (!archivo?.length) throw new BadRequestException('Elegí una imagen');
    if (archivo.length > LOGO_MAXIMO) {
      throw new PayloadTooLargeException(MENSAJE_LOGO_GRANDE);
    }
    // Por el contenido, no por el nombre ni el tipo que manda el navegador.
    const tipo = tipoDeImagen(archivo);
    if (!tipo) {
      throw new BadRequestException('El logo tiene que ser PNG, JPG o WebP');
    }
    await this.prisma.negocio.update({
      where: { id: negocioId },
      data: { logo: new Uint8Array(archivo), logoTipo: tipo },
    });
    return this.datos(negocioId);
  }

  async borrarLogo(negocioId: string) {
    await this.prisma.negocio.update({
      where: { id: negocioId },
      data: { logo: null, logoTipo: null },
    });
  }

  async logo(negocioId: string) {
    const { logo, logoTipo } = await this.prisma.negocio.findUniqueOrThrow({
      where: { id: negocioId },
      select: { logo: true, logoTipo: true },
    });
    if (!logo || !logoTipo) {
      throw new NotFoundException('La empresa no tiene logo');
    }
    return { logo: Buffer.from(logo), tipo: logoTipo };
  }
}
