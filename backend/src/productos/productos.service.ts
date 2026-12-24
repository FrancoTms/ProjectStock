import { ConflictException, Injectable } from '@nestjs/common';
import { registrarActividad } from '../auditoria/registrar-actividad.js';
import { Prisma } from '../generated/prisma/client.js';
import { PermisosService } from '../permisos/permisos.service.js';
import { ControlPlanService } from '../planes/control-plan.service.js';
import { CrearProductoDto } from './dto/crear-producto.dto.js';
import { abrirStockDeProducto } from './stock-inicial.js';

// Sin el costo: lo ve solo quien tiene permiso.
const DATOS_PRODUCTO = {
  id: true,
  sku: true,
  nombre: true,
  descripcion: true,
  unidadMedida: true,
  precioVenta: true,
  alicuotaIva: true,
  activo: true,
  creadoEn: true,
} satisfies Prisma.ProductoSelect;

// Con el código, la pantalla marca el campo que hay que corregir.
const repetido = (codigo: string, message: string) =>
  new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    codigo,
    message,
  });

@Injectable()
export class ProductosService {
  constructor(
    private readonly control: ControlPlanService,
    private readonly permisos: PermisosService,
  ) {}

  // Alta (HU-02-01). Nace activo y con stock 0 en todas las sucursales.
  async crear(
    negocioId: string,
    actorId: string,
    { sku: skuElegido, codigoBarras, ...datos }: CrearProductoDto,
  ) {
    if (typeof datos.precioCosto === 'number') {
      await this.permisos.exigir(actorId, ['costos.ver']);
    }
    // No ocupa cupo, pero conCupo() atiende las altas de la empresa de a una: dos a
    // la vez no pueden tomar el mismo SKU generado ni el mismo código de barras.
    return this.control.conCupo(negocioId, [], async (tx) => {
      if (skuElegido) await this.exigirSkuLibre(tx, skuElegido);
      if (codigoBarras) await this.exigirCodigoLibre(tx, codigoBarras);
      const sku = skuElegido ?? (await this.siguienteSku(tx, negocioId));

      const producto = await tx.producto.create({
        data: { ...datos, negocioId, sku },
        select: DATOS_PRODUCTO,
      });
      if (codigoBarras) {
        await tx.codigoBarras.create({
          data: { negocioId, productoId: producto.id, codigo: codigoBarras },
        });
      }
      await abrirStockDeProducto(tx, negocioId, producto.id);
      await registrarActividad(tx, negocioId, {
        accion: 'producto.crear',
        usuarioId: actorId,
        entidadId: producto.id,
        entidad: producto.nombre,
        // El costo no va: el registro lo puede leer quien no tiene permiso para verlo.
        despues: {
          nombre: producto.nombre,
          descripcion: producto.descripcion,
          sku,
          codigoBarras,
          unidadMedida: producto.unidadMedida,
          precioVenta: Number(producto.precioVenta),
          alicuotaIva: producto.alicuotaIva && Number(producto.alicuotaIva),
        },
      });
      return { ...producto, codigosBarras: codigoBarras ? [codigoBarras] : [] };
    });
  }

  private async exigirSkuLibre(tx: Prisma.TransactionClient, sku: string) {
    const otro = await tx.producto.findFirst({
      where: { sku },
      select: { nombre: true },
    });
    if (!otro) return;
    throw repetido('SKU_REPETIDO', `Ese SKU ya lo usa "${otro.nombre}"`);
  }

  private async exigirCodigoLibre(
    tx: Prisma.TransactionClient,
    codigo: string,
  ) {
    const otro = await tx.codigoBarras.findFirst({
      where: { codigo, producto: { activo: true } },
      select: { producto: { select: { nombre: true, sku: true } } },
    });
    if (!otro) return;
    const { nombre, sku } = otro.producto;
    throw repetido(
      'CODIGO_BARRAS_REPETIDO',
      `Ese código de barras ya lo usa "${nombre}" (SKU ${sku})`,
    );
  }

  // Sigue al número más alto que ya haya con esta forma, aunque lo hayan escrito a
  // mano: P-00001, P-00002…
  private async siguienteSku(tx: Prisma.TransactionClient, negocioId: string) {
    const [{ ultimo }] = await tx.$queryRaw<{ ultimo: bigint | null }[]>`
      SELECT MAX(CAST(SUBSTRING(sku, 3) AS UNSIGNED)) AS ultimo
      FROM productos
      WHERE negocio_id = ${negocioId} AND sku REGEXP '^P-[0-9]{1,9}$'`;
    return `P-${String(Number(ultimo ?? 0) + 1).padStart(5, '0')}`;
  }
}
