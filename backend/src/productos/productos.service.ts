import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable } from '@nestjs/common';
import { registrarActividad } from '../auditoria/registrar-actividad.js';
import {
  buscarCategoria,
  nombreCompletoCategoria,
} from '../categorias/categorias.js';
import { Prisma } from '../generated/prisma/client.js';
import { DATOS_MARCA, elegirMarca } from '../marcas/marcas.js';
import { PermisosService } from '../permisos/permisos.service.js';
import { ControlPlanService } from '../planes/control-plan.service.js';
import { exigirVerificadores } from './codigos-barras.js';
import { CrearProductoDto } from './dto/crear-producto.dto.js';
import type { VariantesDto } from './dto/variantes.dto.js';
import {
  exigirCodigosDistintos,
  exigirCodigosLibres,
  exigirSkusDistintos,
  exigirSkusLibres,
  identificadoresCodigo,
  identificadoresSku,
  siguienteSku,
  siSonCasiIguales,
  skusEnUso,
} from './identificadores.js';
import { exigirPrecioSobreCosto } from './precios.js';
import { abrirStockDeProducto } from './stock-inicial.js';
import {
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
  marca: { select: DATOS_MARCA },
  creadoEn: true,
} satisfies Prisma.ProductoSelect;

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
    {
      sku: skuElegido,
      codigosBarras: codigosPedidos,
      variantes,
      aunqueBajoCosto,
      marca: nombreMarca,
      ...datos
    }: CrearProductoDto,
  ) {
    const codigosBarras = codigosPedidos ?? [];
    if (typeof datos.precioCosto === 'number') {
      await this.permisos.exigir(actorId, ['costos.ver']);
    }
    if (datos.controlaVencimiento) {
      await this.control.exigirFuncion(negocioId, 'CONTROL_INVENTARIO');
    }
    if (variantes) {
      await this.control.exigirFuncion(negocioId, 'PRODUCTOS_AVANZADOS');
      if (codigosBarras.length) {
        throw new BadRequestException(
          'Con variantes, los códigos de barras van en cada una',
        );
      }
      exigirVariantesValidas(variantes);
    }
    // Con un costo ya se controló que lo puede ver.
    if (!aunqueBajoCosto) {
      const precioCosto = datos.precioCosto ?? null;
      exigirPrecioSobreCosto(
        datos.nombre,
        variantes
          ? variantes.combinaciones.map((c) => ({
              variante: nombreVariante(c.valores),
              precioVenta: c.precioVenta ?? datos.precioVenta,
              precioCosto,
            }))
          : [{ variante: null, precioVenta: datos.precioVenta, precioCosto }],
      );
    }
    const combinaciones = variantes?.combinaciones ?? [];
    const skus = identificadoresSku(skuElegido, combinaciones);
    const codigos = identificadoresCodigo(codigosBarras, combinaciones);
    exigirVerificadores(codigos);
    // No ocupa cupo, pero conCupo() atiende las altas de la empresa de a una: dos a
    // la vez no pueden tomar el mismo SKU generado ni el mismo código de barras.
    return this.control.conCupo(negocioId, [], async (tx) => {
      exigirSkusDistintos(skus);
      await exigirSkusLibres(tx, skus);
      exigirCodigosDistintos(codigos);
      await exigirCodigosLibres(tx, codigos);
      const categoria = datos.categoriaId
        ? await buscarCategoria(tx, datos.categoriaId)
        : null;
      const marca = nombreMarca
        ? await elegirMarca(tx, negocioId, actorId, nombreMarca)
        : null;
      const sku = skuElegido ?? (await siguienteSku(tx, negocioId));

      const producto = await tx.producto.create({
        data: {
          ...datos,
          negocioId,
          sku,
          marcaId: marca?.id,
          conVariantes: !!variantes,
        },
        select: DATOS_PRODUCTO,
      });
      await tx.codigoBarras.createMany({
        data: codigosBarras.map((codigo) => ({
          negocioId,
          productoId: producto.id,
          codigo,
        })),
      });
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
          codigoBarras: codigosBarras,
          unidadMedida: producto.unidadMedida,
          controlaVencimiento: datos.controlaVencimiento || null,
          categoria: categoria && nombreCompletoCategoria(categoria),
          marca: marca?.nombre,
          precioVenta: Number(producto.precioVenta),
          alicuotaIva: producto.alicuotaIva && Number(producto.alicuotaIva),
          variantes: creadas.map((v) => v.variante),
        },
      });
      return {
        ...producto,
        codigosBarras,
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
      | 'nombre'
      | 'unidadMedida'
      | 'precioVenta'
      | 'precioCosto'
      | 'alicuotaIva'
      | 'controlaVencimiento'
    > & { id: string; sku: string },
    { atributos, combinaciones }: VariantesDto,
  ) {
    const usados = await skusEnUso(
      tx,
      padre.sku,
      combinaciones.flatMap((c) => c.sku ?? []),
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
          controlaVencimiento: padre.controlaVencimiento,
          sku: v.sku,
          variante: v.variante,
          ordenVariante,
          precioVenta: v.precioVenta,
          precioPropio: v.precioPropio,
        })),
      });
    } catch (error) {
      siSonCasiIguales(error);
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
        (v.codigosBarras ?? []).map((codigo) => ({
          negocioId,
          productoId: v.id,
          codigo,
        })),
      ),
    });
    return variantes.map(
      ({ id, variante, sku, precioVenta, codigosBarras }) => ({
        id,
        variante,
        sku,
        precioVenta: String(precioVenta),
        codigosBarras: codigosBarras ?? [],
      }),
    );
  }
}
