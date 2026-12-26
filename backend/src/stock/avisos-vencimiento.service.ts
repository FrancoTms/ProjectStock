import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { publicarAviso } from '../avisos/publicar-aviso.js';
import { Prisma, type UnidadMedida } from '../generated/prisma/client.js';
import {
  diasEntre,
  fechaLocal,
  HORA_DE_AVISO,
  horaLocal,
  sumarDias,
} from '../planes/vencimiento.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { textoConUnidad } from '../productos/unidades.js';
import { conVariante } from '../productos/variantes.js';
import { enumerar, recortar } from './alertas.js';
import type { EstadoVencimiento } from './dto/vencimientos.dto.js';
import { textoDia } from './lotes.js';

const INTERVALO = 15 * 60_000;

type Empresa = { id: string; zonaHoraria: string; dias: number };

type Lote = {
  id: string;
  sucursalId: string;
  codigo: string;
  vencimiento: string;
  cantidad: Prisma.Decimal;
  nombre: string;
  variante: string | null;
  unidadMedida: UnidadMedida;
};

// Avisa cuando a un lote con stock le faltan los días que eligió la empresa y cuando vence
// (HU-02-40): una vez cada uno. Va una vez por día, desde las 9 de la empresa; se revisa
// más seguido por las zonas horarias y por si el servidor estuvo apagado.
@Injectable()
export class AvisosVencimientoService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AvisosVencimientoService.name);
  private temporizador?: ReturnType<typeof setInterval>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  onModuleInit() {
    // En los tests se llama a avisar() a mano.
    if (this.config.get<string>('NODE_ENV') === 'test') return;
    const revisar = () =>
      this.avisar().catch((error: unknown) =>
        this.logger.error('No se pudieron avisar los vencimientos', error),
      );
    void revisar();
    this.temporizador = setInterval(revisar, INTERVALO);
    this.temporizador.unref();
  }

  onModuleDestroy() {
    clearInterval(this.temporizador);
  }

  // `negocioId` acota a una empresa, para los tests.
  async avisar(ahora = new Date(), negocioId?: string) {
    // Un día de más por las zonas horarias: después decide revisar().
    const manana = sumarDias(fechaLocal(ahora, 'UTC'), 1);
    const empresas = await this.prisma.$queryRaw<Empresa[]>(Prisma.sql`
      SELECT n.id, n.zona_horaria AS zonaHoraria, n.dias_aviso_vencimiento AS dias
      FROM negocios n
      WHERE n.estado = 'ACTIVO'
        ${negocioId ? Prisma.sql`AND n.id = ${negocioId}` : Prisma.empty}
        AND EXISTS (
          SELECT 1 FROM lotes l
          WHERE l.negocio_id = n.id
            AND ${this.pendiente(manana, Prisma.sql`n.dias_aviso_vencimiento`)})`);
    for (const empresa of empresas) {
      if (horaLocal(ahora, empresa.zonaHoraria) < HORA_DE_AVISO) continue;
      try {
        await this.revisar(empresa, fechaLocal(ahora, empresa.zonaHoraria));
      } catch (error) {
        // Que una empresa falle no deja sin aviso a las demás.
        this.logger.error(
          `No se pudieron avisar los vencimientos a la empresa ${empresa.id}`,
          error,
        );
      }
    }
  }

  // Con stock y con algo por avisar ese día. l: lotes.
  private pendiente(hoy: string, dias: Prisma.Sql) {
    return Prisma.sql`l.cantidad > 0
      AND l.vencimiento <= DATE_ADD(${hoy}, INTERVAL ${dias} DAY)
      AND (l.aviso_vencimiento IS NULL
        OR (l.aviso_vencimiento = 'POR_VENCER' AND l.vencimiento < ${hoy}))`;
  }

  private async revisar({ id: negocioId, dias }: Empresa, hoy: string) {
    await this.prisma.$transaction(async (tx) => {
      // SKIP LOCKED: si otro servidor ya los está avisando, o se están moviendo, no se
      // espera. Lo que falte queda para la próxima.
      const lotes = await tx.$queryRaw<Lote[]>(Prisma.sql`
        SELECT l.id, l.sucursal_id AS sucursalId, l.codigo, l.cantidad,
          DATE_FORMAT(l.vencimiento, '%Y-%m-%d') AS vencimiento,
          p.nombre, p.variante, p.unidad_medida AS unidadMedida
        FROM lotes l
        JOIN productos p ON p.id = l.producto_id AND p.activo = true
        WHERE l.negocio_id = ${negocioId}
          AND ${this.pendiente(hoy, Prisma.sql`${dias}`)}
        ORDER BY l.vencimiento, p.nombre, p.orden_variante, l.id
        FOR UPDATE OF l SKIP LOCKED`);

      const sucursales = [...new Set(lotes.map((l) => l.sucursalId))];
      for (const estado of ['VENCIDO', 'POR_VENCER'] as const) {
        const suyos = lotes.filter(
          (l) => l.vencimiento < hoy === (estado === 'VENCIDO'),
        );
        if (!suyos.length) continue;
        await tx.lote.updateMany({
          where: { negocioId, id: { in: suyos.map((l) => l.id) } },
          data: { avisoVencimiento: estado },
        });
        // Un aviso por sucursal, y no por lote.
        for (const sucursalId of sucursales) {
          const grupo = suyos.filter((l) => l.sucursalId === sucursalId);
          if (!grupo.length) continue;
          await publicarAviso(tx, negocioId, {
            tipo: 'VENCIMIENTO_LOTES',
            sucursalId,
            ...redactar(estado, grupo, hoy),
          });
        }
      }
    });
  }
}

function redactar(estado: EstadoVencimiento, lotes: Lote[], hoy: string) {
  const vencido = estado === 'VENCIDO';
  if (lotes.length > 1) {
    return {
      titulo: `${lotes.length} lotes ${vencido ? 'vencieron' : 'están por vencer'}`,
      mensaje: enumerar(
        lotes.map(
          (l) =>
            `${recortar(conVariante(l))}, lote ${l.codigo}: ${textoDia(l.vencimiento)} (${textoConUnidad(l.cantidad, l.unidadMedida)})`,
        ),
      ),
    };
  }
  const [lote] = lotes;
  const dias = diasEntre(hoy, lote.vencimiento);
  const cuando = dias === 0 ? 'hoy' : dias === 1 ? 'mañana' : `en ${dias} días`;
  return {
    titulo: `${recortar(conVariante(lote))} ${vencido ? 'venció' : `vence ${cuando}`}`,
    mensaje: `Lote ${lote.codigo}, ${vencido ? 'venció' : 'vence'} el ${textoDia(lote.vencimiento)}. Stock: ${textoConUnidad(lote.cantidad, lote.unidadMedida)}.`,
  };
}
