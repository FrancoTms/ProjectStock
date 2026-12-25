import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import {
  registrarActividad,
  registrarActividades,
} from '../../auditoria/registrar-actividad.js';
import {
  DATOS_CATEGORIA,
  nombreCompletoCategoria,
} from '../../categorias/categorias.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { CodigoPermiso } from '../../permisos/catalogo.js';
import { PermisosService } from '../../permisos/permisos.service.js';
import { ControlPlanService } from '../../planes/control-plan.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { porTandas } from '../importacion/evaluar.js';
import { iguales, margenDe } from '../precios.js';
import { registrarPrecios } from '../registrar-precios.js';
import { conVariante } from '../variantes.js';
import { type Ajuste, calcular, exigirPorcentajeValido } from './calcular.js';
import type {
  ActualizarPreciosDto,
  RevisarPreciosDto,
} from './dto/actualizar-precios.dto.js';

const PRODUCTOS_MAXIMOS = 5000;

// Con el máximo de productos tarda varios segundos.
const TIEMPO_MAXIMO = 120_000;

const DATOS = {
  id: true,
  nombre: true,
  sku: true,
  precioCosto: true,
  precioVenta: true,
  conVariantes: true,
  variantes: {
    orderBy: { ordenVariante: 'asc' },
    select: {
      id: true,
      variante: true,
      sku: true,
      precioVenta: true,
      precioPropio: true,
    },
  },
} satisfies Prisma.ProductoSelect;

type Fila = Awaited<ReturnType<ActualizacionPreciosService['evaluar']>>[number];

const conflicto = (codigo: string, message: string) =>
  new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    codigo,
    message,
  });

// Actualización masiva de precios (HU-02-12): se muestra cómo quedaría cada producto y se
// vuelve a mandar lo mismo para confirmar.
@Injectable()
export class ActualizacionPreciosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly control: ControlPlanService,
    private readonly permisos: PermisosService,
  ) {}

  // No guarda nada.
  async revisar(negocioId: string, actorId: string, dto: RevisarPreciosDto) {
    const verCostos = await this.exigirPermisos(actorId, dto);
    const filas = await this.evaluar(this.prisma.deEmpresa(negocioId), dto);
    const visibles = filas.map((fila) => paraMostrar(fila, verCostos));
    const actualizables = visibles.filter((fila) => !fila.problema);
    return {
      huella: huellaDe(dto, visibles),
      resumen: {
        actualizar: actualizables.length,
        sinCambiar: visibles.length - actualizables.length,
        bajoCosto: actualizables.filter((fila) => fila.bajoCosto).length,
      },
      filas: visibles,
    };
  }

  // Actualiza todos los que se vieron, o ninguno si algo falla o si cambió alguno.
  async actualizar(
    negocioId: string,
    actorId: string,
    { huella, aunqueBajoCosto, ...dto }: ActualizarPreciosDto,
  ) {
    const verCostos = await this.exigirPermisos(actorId, dto);
    // conCupo() atiende de a uno los cambios del catálogo: lo que se calcula acá sigue
    // valiendo al guardar.
    return this.control.conCupo(
      negocioId,
      [],
      async (tx) => {
        const filas = await this.evaluar(tx, dto);
        const visibles = filas.map((fila) => paraMostrar(fila, verCostos));
        if (huellaDe(dto, visibles) !== huella) {
          throw conflicto(
            'PRECIOS_CAMBIARON',
            'Los productos cambiaron desde que viste la vista previa. No actualizamos nada: volvé a revisarla',
          );
        }
        const actualizables = filas.filter((fila) => !fila.problema);
        if (!actualizables.length) {
          throw new BadRequestException('No hay ningún precio para actualizar');
        }
        if (
          !aunqueBajoCosto &&
          visibles.some((fila) => !fila.problema && fila.bajoCosto)
        ) {
          throw conflicto(
            'PRECIO_BAJO_COSTO',
            'Hay precios de venta que quedan por debajo del costo',
          );
        }
        await this.guardar(tx, negocioId, actorId, dto, actualizables);
        return { actualizados: actualizables.length };
      },
      TIEMPO_MAXIMO,
    );
  }

  // Devuelve si puede ver los costos.
  private async exigirPermisos(actorId: string, dto: RevisarPreciosDto) {
    exigirPorcentajeValido(dto);
    const necesarios: CodigoPermiso[] = [
      ...(dto.que === 'COSTO' ? [] : (['precios.editar'] as const)),
      ...(dto.que === 'PRECIO' ? [] : (['costos.ver'] as const)),
    ];
    await this.permisos.exigir(actorId, necesarios);
    const { permisos } = await this.permisos.delUsuario(actorId);
    return permisos.includes('costos.ver');
  }

  private async evaluar(
    db: Prisma.TransactionClient,
    {
      alcance,
      categoriaId,
      marcaId,
      excluidos,
      productoIds,
      ...ajuste
    }: RevisarPreciosDto,
  ) {
    const where: Prisma.ProductoWhereInput = {
      activo: true,
      productoPadreId: null,
      ...(alcance === 'SELECCION'
        ? { id: { in: productoIds } }
        : {
            id: { notIn: excluidos ?? [] },
            marcaId: marcaId ?? undefined,
            categoria: categoriaId
              ? { OR: [{ id: categoriaId }, { categoriaPadreId: categoriaId }] }
              : undefined,
          }),
    };
    const productos = await db.producto.findMany({
      where,
      orderBy: [{ nombre: 'asc' }, { id: 'asc' }],
      take: PRODUCTOS_MAXIMOS + 1,
      select: DATOS,
    });
    if (productos.length > PRODUCTOS_MAXIMOS) {
      throw new BadRequestException(
        'Son más de 5.000 productos: elegí una categoría o una marca para actualizarlos por partes',
      );
    }
    return productos.map((producto) => ({
      producto,
      ...calcular(producto, ajuste),
    }));
  }

  private async guardar(
    tx: Prisma.TransactionClient,
    negocioId: string,
    actorId: string,
    dto: RevisarPreciosDto,
    filas: Fila[],
  ) {
    // La fecha es la versión: quien tenga abierta la edición de uno se entera.
    const actualizadoEn = new Date();
    for (const { producto, costo, precio, propios } of filas) {
      const datos = {
        precioCosto: costo.despues,
        precioVenta: precio.despues,
        actualizadoEn,
      };
      await tx.producto.update({
        where: { id: producto.id },
        data: datos,
        select: { id: true },
      });
      if (!producto.conVariantes) continue;
      await tx.producto.updateMany({
        where: { productoPadreId: producto.id, precioPropio: false },
        data: datos,
      });
      for (const { id, despues } of propios) {
        await tx.producto.update({
          where: { id },
          data: { ...datos, precioVenta: despues },
          select: { id: true },
        });
      }
    }

    await registrarActividad(tx, negocioId, {
      accion: 'producto.actualizar_precios',
      usuarioId: actorId,
      entidad: `${filas.length} ${filas.length === 1 ? 'producto' : 'productos'}`,
      despues: await this.paraElRegistro(tx, dto),
    });
    await porTandas(filas, async (tanda) => {
      const precios = tanda.flatMap(preciosDe);
      // Del costo no queda nada: el registro lo puede leer quien no tiene permiso para
      // verlo.
      await registrarActividades(
        tx,
        negocioId,
        actorId,
        precios.map(({ productoId, entidad, antes, despues }) => ({
          accion: 'producto.editar',
          entidadId: productoId,
          entidad,
          antes: { precioVenta: Number(antes.precioVenta) },
          despues: { precioVenta: Number(despues.precioVenta) },
        })),
      );
      await registrarPrecios(tx, negocioId, {
        origen: 'MASIVO',
        usuarioId: actorId,
        cambios: precios,
      });
      return [];
    });
  }

  private async paraElRegistro(
    tx: Prisma.TransactionClient,
    { alcance, categoriaId, marcaId, que, tipo, valor }: RevisarPreciosDto,
  ) {
    const filtra = alcance === 'FILTRO';
    const categoria =
      filtra && categoriaId
        ? await tx.categoria.findFirst({
            where: { id: categoriaId },
            select: DATOS_CATEGORIA,
          })
        : null;
    const marca =
      filtra && marcaId
        ? await tx.marca.findFirst({
            where: { id: marcaId },
            select: { nombre: true },
          })
        : null;
    // Un monto va como número: se muestra en la moneda de la empresa.
    const cuanto =
      tipo === 'MONTO'
        ? Math.abs(valor)
        : `${String(Math.abs(valor)).replace('.', ',')} %`;
    return {
      preciosActualizados: {
        COSTO: ['Costo'],
        PRECIO: ['Precio de venta'],
        AMBOS: ['Costo', 'Precio de venta'],
      }[que],
      aumento: valor > 0 ? cuanto : null,
      descuento: valor < 0 ? cuanto : null,
      categoria: categoria && nombreCompletoCategoria(categoria),
      marca: marca?.nombre,
    };
  }
}

// Los que van al historial: el producto y sus variantes con un precio propio que cambió.
function preciosDe({ producto, costo, precio, propios }: Fila) {
  const entrada = (
    productoId: string,
    variante: string | null,
    { antes, despues }: Fila['precio'],
  ) => ({
    productoId,
    entidad: conVariante({ nombre: producto.nombre, variante }).slice(0, 255),
    antes: { precioCosto: costo.antes, precioVenta: antes },
    despues: { precioCosto: costo.despues, precioVenta: despues },
  });
  const variantes = new Map(producto.variantes.map((v) => [v.id, v.variante]));
  return [
    entrada(producto.id, null, precio),
    ...propios
      .filter((p) => !iguales(p.antes, p.despues))
      .map((p) => entrada(p.id, variantes.get(p.id)!, p)),
  ];
}

// Sin permiso para ver los costos, tampoco se dice cuáles quedan por debajo: revelaría
// entre qué valores están.
function paraMostrar(
  { producto, costo, precio, propios, problema }: Fila,
  verCostos: boolean,
) {
  const margenes = ({ antes, despues }: Fila['precio']) => ({
    antes: margenDe(antes, costo.antes),
    despues: margenDe(despues, costo.despues),
  });
  const mostrar = (p: Fila['precio']) => ({
    precio: { antes: p.antes, despues: p.despues },
    ...(verCostos && { margen: margenes(p), bajoCosto: p.bajoCosto }),
  });
  const variantes = new Map(producto.variantes.map((v) => [v.id, v]));
  return {
    id: producto.id,
    nombre: producto.nombre,
    sku: producto.sku,
    conVariantes: producto.conVariantes,
    problema,
    ...(verCostos && { costo }),
    ...mostrar(precio),
    // Alguno de sus precios, contando los de sus variantes.
    ...(verCostos && {
      bajoCosto: [precio, ...propios].some((p) => p.bajoCosto),
    }),
    // Solo las que tienen un precio propio.
    variantes: propios.map(({ id, ...p }) => ({
      id,
      variante: variantes.get(id)!.variante,
      sku: variantes.get(id)!.sku,
      ...mostrar(p),
    })),
  };
}

// Cambia si cambia lo que se pidió o cómo quedaría algún producto.
const huellaDe = (
  { que, tipo, valor, redondeo, sentido }: Ajuste,
  filas: ReturnType<typeof paraMostrar>[],
) =>
  createHash('sha256')
    .update(
      JSON.stringify([
        [que, tipo, valor, redondeo, sentido],
        filas.map((fila) => [
          fila.id,
          fila.problema,
          fila.costo,
          fila.precio,
          fila.bajoCosto,
          fila.variantes.map((v) => [v.id, v.precio]),
        ]),
      ]),
    )
    .digest('hex');
