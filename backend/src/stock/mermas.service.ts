import { BadRequestException, Injectable } from '@nestjs/common';
import { registrarActividad } from '../auditoria/registrar-actividad.js';
import { Prisma, type UnidadMedida } from '../generated/prisma/client.js';
import { PermisosService } from '../permisos/permisos.service.js';
import { finDelDia, sumarDias } from '../planes/vencimiento.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  errorDeCantidad,
  textoCantidad,
  UNIDADES,
} from '../productos/unidades.js';
import { conVariante } from '../productos/variantes.js';
import { AccesoSucursalesService } from '../sucursales/acceso-sucursales.service.js';
import { ESTA_ANULADO } from './anulaciones.js';
import {
  type FiltrosMermasDto,
  type RegistrarMermaDto,
  type TipoMerma,
  TIPOS_MERMA,
} from './dto/mermas.dto.js';
import {
  bloquearStock,
  productoNoDisponible,
  registrarMovimientos,
} from './registrar-movimientos.js';

// Lo que se perdió de un tipo en una sucursal, en cada unidad de medida.
type Grupo = {
  sucursalId: string;
  tipo: TipoMerma;
  unidadMedida: UnidadMedida;
  cantidad: Prisma.Decimal;
  // null = ninguna tenía costo.
  importe: Prisma.Decimal | null;
  sinCosto: bigint;
};

// Mermas y consumo interno (HU-02-26). Cada una es un movimiento MERMA, con su tipo en
// el motivo y el costo que tenía el producto en ese momento.
@Injectable()
export class MermasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly acceso: AccesoSucursalesService,
    private readonly permisos: PermisosService,
  ) {}

  // Se registran todas o ninguna.
  async registrar(
    negocioId: string,
    actorId: string,
    { sucursalId, tipo, observacion, productos: pedidos }: RegistrarMermaDto,
  ) {
    const [sucursal] = await this.acceso.exigirParaOperar(actorId, [
      sucursalId,
    ]);

    await this.prisma.deEmpresa(negocioId).$transaction(async (tx) => {
      const ids = pedidos.map((p) => p.productoId);
      const stock = await bloquearStock(tx, negocioId, sucursalId, ids);
      const productos = await tx.producto.findMany({
        where: { id: { in: ids }, activo: true },
        select: {
          id: true,
          nombre: true,
          variante: true,
          unidadMedida: true,
          precioCosto: true,
        },
      });
      if (productos.length !== ids.length) throw productoNoDisponible();
      const porId = new Map(productos.map((p) => [p.id, p]));
      const lineas = pedidos.map(({ productoId, cantidad, loteId }) => {
        const producto = porId.get(productoId)!;
        const nombre = conVariante(producto);
        const error = errorDeCantidad(producto.unidadMedida, cantidad);
        if (error) throw new BadRequestException(`${nombre}: ${error}`);
        const habia = stock.get(productoId)!;
        return {
          productoId,
          nombre,
          cantidad: new Prisma.Decimal(cantidad).negated(),
          costoUnitario: producto.precioCosto,
          loteId,
          habia,
          queda: habia.minus(cantidad),
        };
      });

      await registrarMovimientos(tx, negocioId, {
        tipo: 'MERMA',
        sucursalId,
        usuarioId: actorId,
        motivo: tipo,
        observacion,
        // No se puede perder lo que no hay, aunque la empresa venda en negativo.
        exigirDisponible: true,
        movimientos: lineas.map(
          ({ productoId, cantidad, costoUnitario, loteId }) => ({
            productoId,
            cantidad,
            costoUnitario,
            loteId,
          }),
        ),
      });
      const una = lineas.length === 1 ? lineas[0] : null;
      await registrarActividad(tx, negocioId, {
        accion: 'stock.registrar_merma',
        usuarioId: actorId,
        entidadId: una?.productoId,
        entidad: una ? una.nombre.slice(0, 255) : `${lineas.length} productos`,
        antes: { stock: una && Number(una.habia) },
        despues: {
          stock: una && Number(una.queda),
          productos: una
            ? null
            : lineas.map(
                ({ nombre, habia, queda }) =>
                  `${nombre}: ${textoCantidad(habia)} → ${textoCantidad(queda)}`,
              ),
          motivo: tipo,
          observacion,
          sucursales: [sucursal.nombre],
        },
      });
    });
  }

  // El total, por tipo y por sucursal, sin las que se anularon. El importe es a costo y solo para quien puede
  // ver los costos.
  async totales(
    negocioId: string,
    usuarioId: string,
    { sucursal, tipo, desde, hasta }: FiltrosMermasDto,
  ) {
    if (sucursal) await this.acceso.exigir(usuarioId, sucursal);
    const [aConsultar, disponibles, { permisos }] = await Promise.all([
      sucursal ? [sucursal] : this.acceso.paraConsultar(usuarioId),
      this.acceso.disponibles(usuarioId),
      this.permisos.delUsuario(usuarioId),
    ]);
    const db = this.prisma.deEmpresa(negocioId);
    const { zonaHoraria } = await db.negocio.findFirstOrThrow({
      select: { zonaHoraria: true },
    });

    const condiciones = [
      Prisma.sql`m.negocio_id = ${negocioId}`,
      Prisma.sql`m.tipo = 'MERMA'`,
      Prisma.sql`NOT ${ESTA_ANULADO}`,
      // '' = en ninguna: todavía no le asignaron sucursales.
      Prisma.sql`m.sucursal_id IN (${Prisma.join(aConsultar.length ? aConsultar : [''])})`,
    ];
    if (tipo) condiciones.push(Prisma.sql`m.motivo = ${tipo}`);
    // Los días son los de la empresa, completos.
    if (desde) {
      const anterior = finDelDia(sumarDias(desde, -1), zonaHoraria);
      condiciones.push(Prisma.sql`m.creado_en > ${anterior}`);
    }
    if (hasta) {
      condiciones.push(
        Prisma.sql`m.creado_en <= ${finDelDia(hasta, zonaHoraria)}`,
      );
    }
    const grupos = await db.$queryRaw<Grupo[]>(Prisma.sql`
      SELECT m.sucursal_id AS sucursalId, m.motivo AS tipo,
        p.unidad_medida AS unidadMedida, SUM(-m.cantidad) AS cantidad,
        SUM(ROUND(-m.cantidad * m.costo_unitario, 2)) AS importe,
        COUNT(IF(m.costo_unitario IS NULL, 1, NULL)) AS sinCosto
      FROM movimientos_stock m
      JOIN productos p ON p.id = m.producto_id
      WHERE ${Prisma.join(condiciones, ' AND ')}
      GROUP BY m.sucursal_id, m.motivo, p.unidad_medida`);

    const veCosto = permisos.includes('costos.ver');
    return {
      total: sumar(grupos, veCosto),
      porTipo: TIPOS_MERMA.map((codigo) => ({
        tipo: codigo,
        ...sumar(
          grupos.filter((g) => g.tipo === codigo),
          veCosto,
        ),
      })).filter((t) => t.cantidades.length),
      porSucursal: disponibles
        .map(({ id, nombre }) => ({
          id,
          nombre,
          ...sumar(
            grupos.filter((g) => g.sucursalId === id),
            veCosto,
          ),
        }))
        .filter((s) => s.cantidades.length),
    };
  }
}

// Los kilos no se suman con las unidades: va una cantidad por cada medida.
function sumar(grupos: Grupo[], veCosto: boolean) {
  const cantidades = UNIDADES.flatMap((unidadMedida) => {
    const suyos = grupos.filter((g) => g.unidadMedida === unidadMedida);
    if (!suyos.length) return [];
    return {
      unidadMedida,
      cantidad: Prisma.Decimal.sum(0, ...suyos.map((g) => g.cantidad)),
    };
  });
  return {
    cantidades,
    ...(veCosto && {
      importe: Prisma.Decimal.sum(0, ...grupos.map((g) => g.importe ?? 0)),
      // Cuántas no suman al importe porque el producto no tenía costo.
      sinCosto: grupos.reduce((suma, g) => suma + Number(g.sinCosto), 0),
    }),
  };
}
