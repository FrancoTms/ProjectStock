import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { compare } from 'bcrypt';
import { registrarActividad } from '../../auditoria/registrar-actividad.js';
import { avisarSeguridad } from '../../avisos/publicar-aviso.js';
import { ControlPlanService } from '../../planes/control-plan.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { DarDeBajaDto } from './dto/dar-de-baja.dto.js';
import { DIAS_PARA_REVERTIR, reversibleHasta } from './plazo.js';

// Baja de la empresa (HU-01-33). No borra nada: desde ese momento nadie puede ingresar,
// y StockAI puede revertirla durante DIAS_PARA_REVERTIR.
@Injectable()
export class BajaEmpresaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly control: ControlPlanService,
  ) {}

  // No es un permiso: no se le puede dar a otro rol.
  async exigirDueno(negocioId: string, usuarioId: string) {
    const { rol, passwordHash } = await this.prisma
      .deEmpresa(negocioId)
      .usuario.findUniqueOrThrow({
        where: { id: usuarioId },
        select: { passwordHash: true, rol: { select: { clave: true } } },
      });
    if (rol?.clave !== 'DUENO') throw soloElDueno();
    return passwordHash;
  }

  async darDeBaja(
    negocioId: string,
    actorId: string,
    { nombre, password }: DarDeBajaDto,
  ) {
    const passwordHash = await this.exigirDueno(negocioId, actorId);
    // 400 y no 401: un 401 hace que el front cierre la sesión.
    if (!(await compare(password, passwordHash))) {
      throw new BadRequestException('La contraseña actual no es correcta');
    }

    // conCupo() evita que se cruce con una transferencia de titularidad.
    await this.control.conCupo(negocioId, [], async (tx) => {
      const sigueSiendoDueno = await tx.usuario.count({
        where: { id: actorId, rol: { clave: 'DUENO' } },
      });
      if (!sigueSiendoDueno) throw soloElDueno();
      const empresa = await tx.negocio.findUniqueOrThrow({
        where: { id: negocioId },
        select: { nombre: true, zonaHoraria: true },
      });
      if (nombre !== empresa.nombre.trim()) {
        throw new BadRequestException(
          `El nombre no coincide: escribilo igual que acá, "${empresa.nombre}"`,
        );
      }

      const bajaEn = new Date();
      // La condición sobre el estado evita darla de baja dos veces, o pisar una suspensión.
      const { count } = await tx.negocio.updateMany({
        where: { id: negocioId, estado: 'ACTIVO' },
        data: { estado: 'BAJA', bajaEn },
      });
      if (!count) {
        throw new ConflictException('La empresa ya no está activa');
      }
      await tx.eventoEmpresa.create({
        data: { negocioId, adminId: null, tipo: 'BAJA' },
      });
      await registrarActividad(tx, negocioId, {
        accion: 'empresa.dar_de_baja',
        usuarioId: actorId,
        entidadId: negocioId,
        entidad: empresa.nombre,
      });
      const [anio, mes, dia] = reversibleHasta(
        bajaEn,
        empresa.zonaHoraria,
      ).split('-');
      await avisarSeguridad(tx, actorId, {
        titulo: `Diste de baja ${empresa.nombre}`,
        mensaje: `Desde ahora nadie de la empresa puede ingresar a StockAI. Si te arrepentís, o si no fuiste vos, comunicate con StockAI: la baja se puede revertir durante ${DIAS_PARA_REVERTIR} días, hasta el ${dia}/${mes}/${anio}.`,
      });
    });
  }
}

const soloElDueno = () =>
  new ForbiddenException('Solo el Dueño puede dar de baja la empresa');
