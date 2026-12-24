import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { finDelDia, sumarDias } from '../planes/vencimiento.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  ACCIONES,
  accionesDe,
  CAMPOS,
  MODULOS,
  type Accion,
  type Modulo,
} from './acciones.js';
import { ListarActividadDto } from './dto/listar-actividad.dto.js';
import {
  AUTOR_COMPARTIDO,
  nombreCompleto,
  type Cambio,
} from './registrar-actividad.js';

const POR_PAGINA = 30;

// Consulta del registro de actividad (HU-01-31). No hay forma de editarlo ni de
// borrarlo: se escribe solo con registrarActividad().
@Injectable()
export class AuditoriaService {
  constructor(private readonly prisma: PrismaService) {}

  // Del más nuevo al más viejo, de a una página.
  async listar(
    negocioId: string,
    { usuario, desde, hasta, modulo, accion, antesDe }: ListarActividadDto,
  ) {
    const db = this.prisma.deEmpresa(negocioId);
    const { zonaHoraria } = await db.negocio.findFirstOrThrow({
      select: { zonaHoraria: true },
    });
    const filtros: Prisma.AuditoriaWhereInput[] = [];
    if (usuario) filtros.push({ usuarioId: usuario });
    if (modulo) filtros.push({ accion: { in: accionesDe(modulo) } });
    if (accion) filtros.push({ accion });
    if (desde) {
      const anterior = finDelDia(sumarDias(desde, -1), zonaHoraria);
      filtros.push({ creadoEn: { gt: anterior } });
    }
    if (hasta) {
      filtros.push({ creadoEn: { lte: finDelDia(hasta, zonaHoraria) } });
    }

    const filas = await db.auditoria.findMany({
      where: { AND: filtros },
      orderBy: [{ creadoEn: 'desc' }, { id: 'desc' }],
      // Uno de más, para saber si quedan anteriores.
      take: POR_PAGINA + 1,
      ...(antesDe && { cursor: { id: antesDe }, skip: 1 }),
      select: {
        id: true,
        autor: true,
        accion: true,
        entidad: true,
        cambios: true,
        creadoEn: true,
      },
    });
    return {
      registros: filas.slice(0, POR_PAGINA).map((fila) => {
        const { modulo: codigo, nombre } = ACCIONES[fila.accion as Accion];
        return {
          ...fila,
          accion: nombre,
          modulo: MODULOS[codigo],
          cambios: (fila.cambios as Cambio[]).map((cambio) => ({
            ...cambio,
            nombre: CAMPOS[cambio.campo],
          })),
        };
      }),
      hayMas: filas.length > POR_PAGINA,
    };
  }

  // Lo que se puede elegir en los filtros. Quien consulta el registro puede no
  // tener permiso para ver los usuarios: de ellos va solo el nombre.
  async filtros(negocioId: string) {
    const usuarios = await this.prisma.deEmpresa(negocioId).usuario.findMany({
      orderBy: [{ nombre: 'asc' }, { apellido: 'asc' }],
      select: { id: true, nombre: true, apellido: true, esCompartida: true },
    });
    return {
      usuarios: usuarios.map((usuario) => ({
        id: usuario.id,
        nombre: usuario.esCompartida
          ? AUTOR_COMPARTIDO
          : nombreCompleto(usuario),
      })),
      modulos: (Object.keys(MODULOS) as Modulo[]).map((codigo) => ({
        codigo,
        nombre: MODULOS[codigo],
        acciones: accionesDe(codigo).map((accion) => ({
          codigo: accion,
          nombre: ACCIONES[accion].nombre,
        })),
      })),
    };
  }
}
