import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { registrarActividad } from '../auditoria/registrar-actividad.js';
import {
  buscarCategoria,
  nombreCompletoCategoria,
} from '../categorias/categorias.js';
import { Prisma } from '../generated/prisma/client.js';
import { PermisosService } from '../permisos/permisos.service.js';
import { ControlPlanService } from '../planes/control-plan.service.js';
import { CrearProductoDto } from './dto/crear-producto.dto.js';
import type { CombinacionDto, VariantesDto } from './dto/variantes.dto.js';
import { abrirStockDeProducto } from './stock-inicial.js';
import {
  clave,
  exigirVariantesValidas,
  generarSkuVariante,
  nombreVariante,
} from './variantes.js';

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
  categoriaId: true,
  creadoEn: true,
} satisfies Prisma.ProductoSelect;

// Lo que tiene que ser único. combinacion: la posición de la variante en el pedido;
// sin ella, es del producto.
type Identificador = { valor: string; combinacion?: number };

// Con el código, la pantalla marca el campo que hay que corregir y, si es de una
// variante, en cuál.
const repetido = (
  codigo: 'SKU_REPETIDO' | 'CODIGO_BARRAS_REPETIDO',
  message: string,
  { combinacion }: Identificador,
) =>
  new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    codigo,
    message,
    combinacion,
  });

// "Remera (M / Rojo)"; un producto simple, solo con su nombre.
const conVariante = (p: { nombre: string; variante: string | null }) =>
  p.variante ? `${p.nombre} (${p.variante})` : p.nombre;

const identificadores = (
  propio: string | null | undefined,
  combinaciones: CombinacionDto[],
  campo: 'sku' | 'codigoBarras',
): Identificador[] =>
  [
    { valor: propio },
    ...combinaciones.map((c, combinacion) => ({
      valor: c[campo],
      combinacion,
    })),
  ].filter((i): i is Identificador => !!i.valor);

// El segundo de dos iguales en el mismo pedido.
const segundoIgual = (lista: Identificador[]) => {
  const vistos = new Set<string>();
  return lista.find(({ valor }) => {
    if (vistos.has(clave(valor))) return true;
    vistos.add(clave(valor));
    return false;
  });
};

@Injectable()
export class ProductosService {
  constructor(
    private readonly control: ControlPlanService,
    private readonly permisos: PermisosService,
  ) {}

  // Alta (HU-02-01). Nace activo y con stock 0 en todas las sucursales. Con variantes
  // (HU-02-17), el stock y los códigos de barras son de cada una.
  async crear(
    negocioId: string,
    actorId: string,
    { sku: skuElegido, codigoBarras, variantes, ...datos }: CrearProductoDto,
  ) {
    if (typeof datos.precioCosto === 'number') {
      await this.permisos.exigir(actorId, ['costos.ver']);
    }
    if (variantes) {
      await this.control.exigirFuncion(negocioId, 'PRODUCTOS_AVANZADOS');
      if (codigoBarras) {
        throw new BadRequestException(
          'Con variantes, el código de barras va en cada una',
        );
      }
      exigirVariantesValidas(variantes);
    }
    const combinaciones = variantes?.combinaciones ?? [];
    const skus = identificadores(skuElegido, combinaciones, 'sku');
    const codigos = identificadores(
      codigoBarras,
      combinaciones,
      'codigoBarras',
    );
    // No ocupa cupo, pero conCupo() atiende las altas de la empresa de a una: dos a
    // la vez no pueden tomar el mismo SKU generado ni el mismo código de barras.
    return this.control.conCupo(negocioId, [], async (tx) => {
      await this.exigirSkusLibres(tx, skus);
      await this.exigirCodigosLibres(tx, codigos);
      const categoria = datos.categoriaId
        ? await buscarCategoria(tx, datos.categoriaId)
        : null;
      const sku = skuElegido ?? (await this.siguienteSku(tx, negocioId));

      const producto = await tx.producto.create({
        data: { ...datos, negocioId, sku, conVariantes: !!variantes },
        select: DATOS_PRODUCTO,
      });
      if (codigoBarras) {
        await tx.codigoBarras.create({
          data: { negocioId, productoId: producto.id, codigo: codigoBarras },
        });
      }
      const creadas = variantes
        ? await this.crearVariantes(
            tx,
            negocioId,
            { ...datos, id: producto.id, sku },
            variantes,
          )
        : [];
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
          categoria: categoria && nombreCompletoCategoria(categoria),
          precioVenta: Number(producto.precioVenta),
          alicuotaIva: producto.alicuotaIva && Number(producto.alicuotaIva),
          variantes: creadas.map((v) => v.variante),
        },
      });
      return {
        ...producto,
        codigosBarras: codigoBarras ? [codigoBarras] : [],
        variantes: creadas,
      };
    });
  }

  // Cada una se guarda como un producto más, dentro del que las agrupa. Los SKU y
  // los códigos elegidos ya se controlaron.
  private async crearVariantes(
    tx: Prisma.TransactionClient,
    negocioId: string,
    padre: Pick<
      CrearProductoDto,
      'nombre' | 'unidadMedida' | 'precioVenta' | 'precioCosto' | 'alicuotaIva'
    > & { id: string; sku: string },
    { atributos, combinaciones }: VariantesDto,
  ) {
    const enUso = await tx.producto.findMany({
      where: {
        // Uno largo se recorta para que entren los valores.
        sku: { startsWith: padre.sku.slice(0, 10) },
      },
      select: { sku: true },
    });
    const elegidos = combinaciones.flatMap((c) => c.sku ?? []);
    const usados = new Set(
      [...enUso.map((p) => p.sku), ...elegidos].map(clave),
    );
    const variantes = combinaciones.map((c) => ({
      ...c,
      id: randomUUID(),
      sku: c.sku ?? generarSkuVariante(padre.sku, c.valores, usados),
      variante: nombreVariante(c.valores),
      precioVenta: c.precioVenta ?? padre.precioVenta,
      precioPropio: typeof c.precioVenta === 'number',
    }));

    await tx.atributoProducto.createMany({
      data: atributos.map((nombre, posicion) => ({
        negocioId,
        productoId: padre.id,
        posicion,
        nombre,
      })),
    });
    try {
      await tx.producto.createMany({
        data: variantes.map((v, ordenVariante) => ({
          id: v.id,
          negocioId,
          productoPadreId: padre.id,
          nombre: padre.nombre,
          unidadMedida: padre.unidadMedida,
          precioCosto: padre.precioCosto,
          alicuotaIva: padre.alicuotaIva,
          sku: v.sku,
          variante: v.variante,
          ordenVariante,
          precioVenta: v.precioVenta,
          precioPropio: v.precioPropio,
        })),
      });
    } catch (error) {
      // La base iguala algunos símbolos que clave() distingue, como los emojis.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'Hay variantes con valores o SKU casi iguales: escribilos distinto',
        );
      }
      throw error;
    }
    await tx.valorVariante.createMany({
      data: variantes.flatMap((v) =>
        v.valores.map((valor, posicion) => ({
          negocioId,
          varianteId: v.id,
          posicion,
          valor,
        })),
      ),
    });
    await tx.codigoBarras.createMany({
      data: variantes.flatMap((v) =>
        v.codigoBarras
          ? { negocioId, productoId: v.id, codigo: v.codigoBarras }
          : [],
      ),
    });
    return variantes.map(
      ({ id, variante, sku, precioVenta, codigoBarras }) => ({
        id,
        variante,
        sku,
        precioVenta: String(precioVenta),
        codigosBarras: codigoBarras ? [codigoBarras] : [],
      }),
    );
  }

  private async exigirSkusLibres(
    tx: Prisma.TransactionClient,
    skus: Identificador[],
  ) {
    if (!skus.length) return;
    const igual = segundoIgual(skus);
    if (igual) {
      throw repetido(
        'SKU_REPETIDO',
        `El SKU ${igual.valor} está repetido`,
        igual,
      );
    }
    const otro = await tx.producto.findFirst({
      where: { sku: { in: skus.map((s) => s.valor) } },
      select: { nombre: true, variante: true, sku: true },
    });
    if (!otro) return;
    throw repetido(
      'SKU_REPETIDO',
      `Ese SKU ya lo usa "${conVariante(otro)}"`,
      skus.find((s) => clave(s.valor) === clave(otro.sku)) ?? skus[0],
    );
  }

  private async exigirCodigosLibres(
    tx: Prisma.TransactionClient,
    codigos: Identificador[],
  ) {
    if (!codigos.length) return;
    const igual = segundoIgual(codigos);
    if (igual) {
      throw repetido(
        'CODIGO_BARRAS_REPETIDO',
        `El código de barras ${igual.valor} está repetido`,
        igual,
      );
    }
    const otro = await tx.codigoBarras.findFirst({
      where: {
        codigo: { in: codigos.map((c) => c.valor) },
        producto: { activo: true },
      },
      select: {
        codigo: true,
        producto: { select: { nombre: true, variante: true, sku: true } },
      },
    });
    if (!otro) return;
    throw repetido(
      'CODIGO_BARRAS_REPETIDO',
      `Ese código de barras ya lo usa "${conVariante(otro.producto)}" (SKU ${otro.producto.sku})`,
      codigos.find((c) => clave(c.valor) === clave(otro.codigo)) ?? codigos[0],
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
