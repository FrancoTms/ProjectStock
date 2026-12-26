import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { registrarActividad } from '../auditoria/registrar-actividad.js';
import {
  buscarCategoria,
  DATOS_CATEGORIA,
  nombreCompletoCategoria,
} from '../categorias/categorias.js';
import { Prisma, type UnidadMedida } from '../generated/prisma/client.js';
import { DATOS_MARCA, elegirMarca } from '../marcas/marcas.js';
import { PermisosService } from '../permisos/permisos.service.js';
import { ControlPlanService } from '../planes/control-plan.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { exigirVerificadores } from './codigos-barras.js';
import type {
  EditarProductoDto,
  VarianteEditadaDto,
} from './dto/editar-producto.dto.js';
import {
  exigirCodigosDistintos,
  exigirCodigosLibres,
  exigirCodigosSinUsarEn,
  exigirSkusDistintos,
  exigirSkusLibres,
  identificadoresCodigo,
  identificadoresSku,
  siguienteSku,
  siSonCasiIguales,
  skusEnUso,
} from './identificadores.js';
import { exigirPrecioSobreCosto } from './precios.js';
import { registrarPrecios } from './registrar-precios.js';
import { errorDeCantidad } from './unidades.js';
import { clave, conVariante, generarSkuVariante } from './variantes.js';

// Los de las presentaciones se cambian aparte (HU-02-09).
const CODIGOS = {
  where: { presentacionId: null },
  orderBy: [{ creadoEn: 'asc' }, { codigo: 'asc' }],
  select: { codigo: true },
} satisfies Prisma.Producto$codigosBarrasArgs;

const DATOS_EDITABLES = {
  id: true,
  sku: true,
  nombre: true,
  descripcion: true,
  unidadMedida: true,
  precioCosto: true,
  precioVenta: true,
  alicuotaIva: true,
  imagen: true,
  activo: true,
  conVariantes: true,
  controlaVencimiento: true,
  actualizadoEn: true,
  categoria: { select: DATOS_CATEGORIA },
  marca: { select: DATOS_MARCA },
  codigosBarras: CODIGOS,
  atributos: { orderBy: { posicion: 'asc' }, select: { nombre: true } },
  variantes: {
    orderBy: { ordenVariante: 'asc' },
    select: {
      id: true,
      variante: true,
      sku: true,
      precioVenta: true,
      precioPropio: true,
      activo: true,
      codigosBarras: CODIGOS,
      valoresVariante: {
        orderBy: { posicion: 'asc' },
        select: { valor: true },
      },
    },
  },
} satisfies Prisma.ProductoSelect;

type Producto = Prisma.ProductoGetPayload<{ select: typeof DATOS_EDITABLES }>;

type VarianteCombinada = ReturnType<
  EdicionProductosService['combinar']
>[number];

const idsDe = (producto: Producto) => [
  producto.id,
  ...producto.variantes.map((v) => v.id),
];

const codigosDe = (p: Pick<Producto, 'codigosBarras'>) =>
  p.codigosBarras.map((c) => c.codigo);

// Los que están en la segunda lista y no en la primera.
const sumados = (antes: string[], despues: string[]) =>
  despues.filter((codigo) => !antes.includes(codigo));

const aNumero = (valor: Prisma.Decimal | null) =>
  valor === null ? null : Number(valor);

const conflicto = (codigo: string, message: string) =>
  new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    codigo,
    message,
  });

// Edición de productos (HU-02-04). El stock no se toca: cambia solo con movimientos.
@Injectable()
export class EdicionProductosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly control: ControlPlanService,
    private readonly permisos: PermisosService,
  ) {}

  async buscar(negocioId: string, usuarioId: string, id: string) {
    const { permisos } = await this.permisos.delUsuario(usuarioId);
    const db = this.prisma.deEmpresa(negocioId);
    const producto = await this.leer(db, id);
    const movimiento = await db.movimientoStock.findFirst({
      where: { productoId: { in: idsDe(producto) } },
      select: { id: true },
    });
    const { precioCosto, atributos, variantes, ...datos } = producto;
    return {
      ...datos,
      // Sin permiso no viene: es distinto de no tenerlo cargado.
      ...(permisos.includes('costos.ver') && { precioCosto }),
      codigosBarras: codigosDe(producto),
      // Con los valores de cada variante, para armar un duplicado (HU-02-14).
      atributos: atributos.map((a) => a.nombre),
      variantes: variantes.map((v) => ({
        id: v.id,
        variante: v.variante,
        valores: v.valoresVariante.map((x) => x.valor),
        sku: v.sku,
        precioVenta: v.precioVenta,
        precioPropio: v.precioPropio,
        activo: v.activo,
        codigosBarras: codigosDe(v),
      })),
      // Con movimientos, la unidad de medida queda fija (HU-02-08).
      tieneMovimientos: !!movimiento,
    };
  }

  async editar(
    negocioId: string,
    actorId: string,
    id: string,
    {
      sku: skuPedido,
      codigosBarras,
      variantes: pedidas,
      actualizadoEn,
      aunqueBajoCosto,
      aunquePierdaLotes,
      marca: nombreMarca,
      ...datos
    }: EditarProductoDto,
  ) {
    const { permisos } = await this.permisos.delUsuario(actorId);
    // También para borrarlo: quien no lo ve no tiene que perderlo sin saberlo.
    if (datos.precioCosto !== undefined) {
      await this.permisos.exigir(actorId, ['costos.ver']);
    }
    // conCupo() atiende de a una las altas y las ediciones de la empresa: lo que se
    // controla acá sigue valiendo al guardar.
    await this.control.conCupo(negocioId, [], async (tx) => {
      const antes = await this.leer(tx, id);
      if (antes.actualizadoEn.getTime() !== Date.parse(actualizadoEn)) {
        throw conflicto(
          'PRODUCTO_CAMBIO',
          'Otra persona modificó este producto mientras lo editabas',
        );
      }
      if (antes.conVariantes && codigosBarras?.length) {
        throw new BadRequestException(
          'Con variantes, los códigos de barras van en cada una',
        );
      }
      const propios = idsDe(antes);
      if (datos.unidadMedida !== antes.unidadMedida) {
        // Va antes de guardar: bloquea el stock primero, como los movimientos.
        await this.exigirUnidadLibre(
          tx,
          negocioId,
          propios,
          datos.unidadMedida,
        );
      }
      const { controlaVencimiento = antes.controlaVencimiento } = datos;
      if (controlaVencimiento !== antes.controlaVencimiento) {
        await this.cambiarControl(
          tx,
          negocioId,
          propios,
          controlaVencimiento,
          aunquePierdaLotes,
        );
      }
      const categoria = datos.categoriaId
        ? await buscarCategoria(tx, datos.categoriaId)
        : datos.categoriaId === null
          ? null
          : antes.categoria;
      const marca = nombreMarca
        ? await elegirMarca(tx, negocioId, actorId, nombreMarca)
        : nombreMarca === null
          ? null
          : antes.marca;

      const variantes = this.combinar(antes, pedidas, datos.precioVenta);
      // Cambiar un precio lleva su propio permiso (HU-02-11).
      if (
        !permisos.includes('precios.editar') &&
        this.cambiaPrecios(antes, datos.precioVenta, variantes)
      ) {
        await this.permisos.exigir(actorId, ['precios.editar']);
      }
      if (permisos.includes('costos.ver') && !aunqueBajoCosto) {
        this.exigirPreciosSobreCosto(antes, datos, variantes);
      }
      const skus = identificadoresSku(
        skuPedido === undefined ? antes.sku : skuPedido,
        variantes,
      );
      exigirSkusDistintos(skus);
      await exigirSkusLibres(tx, skus, propios);
      const codigos = codigosBarras ?? codigosDe(antes);
      exigirCodigosDistintos(identificadoresCodigo(codigos, variantes));
      // Los que ya tenía no frenan la edición: en un producto inactivo puede haberlos
      // tomado otro, y pudieron cargarse antes de que se controlara el verificador.
      const nuevos = identificadoresCodigo(
        sumados(codigosDe(antes), codigos),
        variantes.map((v) => ({
          codigosBarras: sumados(codigosDe(v.antes), v.codigosBarras),
        })),
      );
      // Pasarse uno entre variantes tampoco es sumarlo.
      const tenia = [antes, ...antes.variantes].flatMap(codigosDe);
      exigirVerificadores(nuevos.filter(({ valor }) => !tenia.includes(valor)));
      await exigirCodigosSinUsarEn(tx, nuevos, id, {
        soloPresentaciones: true,
      });
      await exigirCodigosLibres(tx, nuevos, propios);

      const sku =
        skuPedido === undefined
          ? antes.sku
          : (skuPedido ?? (await siguienteSku(tx, negocioId)));
      const usados = variantes.some((v) => !v.sku)
        ? await skusEnUso(
            tx,
            sku,
            [sku, ...variantes.flatMap((v) => v.sku ?? [])],
            propios,
          )
        : new Set<string>();
      const finales = variantes.map((v) => ({
        ...v,
        sku:
          v.sku ??
          generarSkuVariante(
            sku,
            v.antes.valoresVariante.map((x) => x.valor),
            usados,
          ),
      }));

      await this.guardarSkus(tx, [
        { id, antes: antes.sku, sku },
        ...finales.map((v) => ({ id: v.id, antes: v.antes.sku, sku: v.sku })),
      ]);
      await this.guardarCodigos(tx, negocioId, [
        { id, antes: codigosDe(antes), codigos },
        ...finales.map((v) => ({
          id: v.id,
          antes: codigosDe(v.antes),
          codigos: v.codigosBarras,
        })),
      ]);
      const producto = await tx.producto.update({
        where: { id },
        // La fecha es la versión: cambia aunque solo se haya tocado una variante.
        data: {
          ...datos,
          marcaId: marca?.id ?? null,
          actualizadoEn: new Date(),
        },
        select: DATOS_EDITABLES,
      });
      if (antes.conVariantes) {
        await this.guardarVariantes(tx, id, datos, finales);
      }
      // De las variantes, solo las que tienen o tenían un precio propio: las demás siguen
      // al producto (HU-02-13).
      await registrarPrecios(tx, negocioId, {
        origen: 'MANUAL',
        usuarioId: actorId,
        cambios: [
          { productoId: id, antes, despues: producto },
          ...finales
            .filter(
              (v) =>
                (v.precioPropio || v.antes.precioPropio) &&
                !v.antes.precioVenta.eq(v.precioVenta),
            )
            .map((v) => ({
              productoId: v.id,
              antes: {
                precioCosto: antes.precioCosto,
                precioVenta: v.antes.precioVenta,
              },
              despues: {
                precioCosto: producto.precioCosto,
                precioVenta: v.precioVenta,
              },
            })),
        ],
      });

      await registrarActividad(tx, negocioId, {
        accion: 'producto.editar',
        usuarioId: actorId,
        entidadId: id,
        entidad: producto.nombre,
        // El costo no va: el registro lo puede leer quien no tiene permiso para verlo.
        antes: {
          ...this.paraElRegistro(antes),
          sku: antes.sku,
          codigoBarras: codigosDe(antes),
          categoria:
            antes.categoria && nombreCompletoCategoria(antes.categoria),
          marca: antes.marca?.nombre,
        },
        despues: {
          ...this.paraElRegistro(producto),
          sku,
          codigoBarras: codigos,
          categoria: categoria && nombreCompletoCategoria(categoria),
          marca: marca?.nombre,
        },
      });
      // De las variantes, solo lo que se les cambió a ellas: el precio que siguen del
      // producto ya quedó arriba.
      for (const v of finales) {
        const cambioPrecio = v.precioPropio || v.antes.precioPropio;
        await registrarActividad(tx, negocioId, {
          accion: 'producto.editar',
          usuarioId: actorId,
          entidadId: v.id,
          entidad: conVariante({
            nombre: producto.nombre,
            variante: v.antes.variante,
          }).slice(0, 255),
          antes: {
            sku: v.antes.sku,
            codigoBarras: codigosDe(v.antes),
            precioVenta: cambioPrecio ? Number(v.antes.precioVenta) : null,
          },
          despues: {
            sku: v.sku,
            codigoBarras: v.codigosBarras,
            precioVenta: cambioPrecio ? v.precioVenta : null,
          },
        });
      }
    });
    return this.buscar(negocioId, actorId, id);
  }

  // Una variante se edita desde el producto que la agrupa: acá no se encuentra.
  private async leer(db: Prisma.TransactionClient, id: string) {
    const producto = await db.producto.findFirst({
      where: { id, productoPadreId: null },
      select: DATOS_EDITABLES,
    });
    if (!producto) throw new NotFoundException('No encontrado');
    return producto;
  }

  private paraElRegistro(p: Producto) {
    return {
      nombre: p.nombre,
      descripcion: p.descripcion,
      unidadMedida: p.unidadMedida,
      controlaVencimiento: p.controlaVencimiento,
      precioVenta: Number(p.precioVenta),
      alicuotaIva: aNumero(p.alicuotaIva),
    };
  }

  private cambiaPrecios(
    antes: Producto,
    precioVenta: number,
    variantes: VarianteCombinada[],
  ) {
    return (
      !antes.precioVenta.eq(precioVenta) ||
      variantes.some(
        (v) =>
          v.precioPropio !== v.antes.precioPropio ||
          !v.antes.precioVenta.eq(v.precioVenta),
      )
    );
  }

  private exigirPreciosSobreCosto(
    antes: Producto,
    {
      nombre,
      precioVenta,
      precioCosto = antes.precioCosto && Number(antes.precioCosto),
    }: Pick<EditarProductoDto, 'nombre' | 'precioVenta' | 'precioCosto'>,
    variantes: VarianteCombinada[],
  ) {
    exigirPrecioSobreCosto(
      nombre,
      antes.conVariantes
        ? variantes.map((v) => ({
            variante: v.antes.variante,
            precioVenta: v.precioVenta,
            precioCosto,
            antes: {
              precioVenta: v.antes.precioVenta,
              precioCosto: antes.precioCosto,
            },
          }))
        : [{ variante: null, precioVenta, precioCosto, antes }],
    );
  }

  // Cómo queda cada variante. sku null = hay que generarlo.
  private combinar(
    { variantes }: Producto,
    pedidas: VarianteEditadaDto[] | null | undefined,
    precioProducto: number,
  ) {
    const porId = new Map(variantes.map((v) => [v.id, v]));
    const lista: VarianteEditadaDto[] =
      pedidas ?? variantes.map(({ id }) => ({ id }));
    if (
      lista.length !== variantes.length ||
      new Set(lista.map((v) => v.id)).size !== lista.length ||
      lista.some((v) => !porId.has(v.id))
    ) {
      throw new BadRequestException(
        'Las variantes no son las de este producto: volvé a abrirlo',
      );
    }
    return lista.map(({ id, sku, codigosBarras, precioVenta }) => {
      const antes = porId.get(id)!;
      const propio =
        precioVenta === undefined && antes.precioPropio
          ? Number(antes.precioVenta)
          : (precioVenta ?? null);
      return {
        id,
        antes,
        sku: sku === undefined ? antes.sku : sku,
        codigosBarras: codigosBarras ?? codigosDe(antes),
        precioVenta: propio ?? precioProducto,
        precioPropio: propio !== null,
      };
    });
  }

  // Cambiar la unidad de algo que ya se movió cambiaría lo que dicen sus movimientos
  // (HU-02-08). Las dos consultas bloquean: si entra un movimiento a la vez, o se lo ve
  // acá o espera y ya se controla con la unidad nueva.
  private async exigirUnidadLibre(
    tx: Prisma.TransactionClient,
    negocioId: string,
    productoIds: string[],
    unidad: UnidadMedida,
  ) {
    const ids = Prisma.join(productoIds);
    const limites = await tx.$queryRaw<
      { minimo: Prisma.Decimal | null; maximo: Prisma.Decimal | null }[]
    >(Prisma.sql`
      SELECT stock_minimo AS minimo, stock_maximo AS maximo
      FROM stock
      WHERE negocio_id = ${negocioId} AND producto_id IN (${ids})
      ORDER BY producto_id, sucursal_id
      FOR UPDATE`);
    const movimientos = await tx.$queryRaw<unknown[]>(Prisma.sql`
      SELECT id FROM movimientos_stock
      WHERE negocio_id = ${negocioId} AND producto_id IN (${ids})
      LIMIT 1
      FOR SHARE`);
    if (movimientos.length) {
      throw conflicto(
        'UNIDAD_CON_MOVIMIENTOS',
        'El producto ya tiene movimientos de stock: la unidad de medida no se puede cambiar',
      );
    }
    const presentaciones = await tx.presentacion.count({
      where: { productoId: { in: productoIds } },
    });
    if (presentaciones) {
      throw conflicto(
        'UNIDAD_CON_PRESENTACIONES',
        'Las presentaciones del producto están en esa unidad de medida: para cambiarla, quitalas antes desde su detalle',
      );
    }
    const noEntra = limites
      .flatMap(({ minimo, maximo }) => [minimo, maximo])
      .some((valor) => valor && errorDeCantidad(unidad, Number(valor)));
    if (noEntra) {
      throw conflicto(
        'UNIDAD_CON_LIMITES',
        'El stock mínimo o máximo tiene decimales y con esa unidad tiene que ser entero: cambialo antes desde Inventario',
      );
    }
  }

  // Empezar o dejar de llevar el stock por lote (HU-02-39). Al empezar, lo que hay queda sin
  // lote. Al dejar, los lotes quedan en 0 y el stock sigue igual. Bloquea el stock primero,
  // como los movimientos.
  private async cambiarControl(
    tx: Prisma.TransactionClient,
    negocioId: string,
    productoIds: string[],
    controla: boolean,
    aunquePierdaLotes = false,
  ) {
    if (
      controla &&
      !(await this.control.incluyeFuncion(negocioId, 'CONTROL_INVENTARIO', tx))
    ) {
      await this.control.exigirFuncion(negocioId, 'CONTROL_INVENTARIO');
    }
    const ids = Prisma.join(productoIds);
    await tx.$queryRaw(Prisma.sql`
      SELECT producto_id FROM stock
      WHERE negocio_id = ${negocioId} AND producto_id IN (${ids})
      ORDER BY producto_id, sucursal_id
      FOR UPDATE`);
    if (controla) return;
    // También bloquea: lee lo último guardado.
    const lotes = await tx.$queryRaw<unknown[]>(Prisma.sql`
      SELECT id FROM lotes
      WHERE negocio_id = ${negocioId} AND producto_id IN (${ids}) AND cantidad > 0
      FOR UPDATE`);
    if (!lotes.length) return;
    if (!aunquePierdaLotes) {
      throw conflicto(
        'PRODUCTO_CON_LOTES',
        `El producto tiene ${lotes.length === 1 ? '1 lote' : `${lotes.length} lotes`} con stock: si dejás de controlar el vencimiento, se pierde qué cantidad vence en cada fecha`,
      );
    }
    await tx.lote.updateMany({
      where: { productoId: { in: productoIds } },
      data: { cantidad: 0 },
    });
  }

  private async guardarSkus(
    tx: Prisma.TransactionClient,
    lista: { id: string; antes: string; sku: string }[],
  ) {
    const cambian = lista.filter((p) => p.sku !== p.antes);
    // Si uno toma el que deja otro, primero se libera: la base no acepta que se
    // repitan ni por un momento.
    const nuevos = new Map(cambian.map((p) => [clave(p.sku), p.id]));
    const liberar = cambian.filter(({ id, antes }) => {
      const quien = nuevos.get(clave(antes));
      return quien !== undefined && quien !== id;
    });
    try {
      for (const { id } of liberar) {
        await tx.producto.update({ where: { id }, data: { sku: id } });
      }
      for (const { id, sku } of cambian) {
        await tx.producto.update({ where: { id }, data: { sku } });
      }
    } catch (error) {
      siSonCasiIguales(error);
    }
  }

  private async guardarCodigos(
    tx: Prisma.TransactionClient,
    negocioId: string,
    lista: { id: string; antes: string[]; codigos: string[] }[],
  ) {
    // Primero se quitan todos: uno puede pasar de una variante a otra.
    const quitar = lista.flatMap(({ id, antes, codigos }) =>
      sumados(codigos, antes).map((codigo) => ({ productoId: id, codigo })),
    );
    const sumar = lista.flatMap(({ id, antes, codigos }) =>
      sumados(antes, codigos).map((codigo) => ({
        negocioId,
        productoId: id,
        codigo,
      })),
    );
    if (quitar.length) {
      await tx.codigoBarras.deleteMany({ where: { OR: quitar } });
    }
    if (sumar.length) await tx.codigoBarras.createMany({ data: sumar });
  }

  // Repiten los datos del producto que las agrupa; el precio, solo las que no tienen
  // uno propio.
  private async guardarVariantes(
    tx: Prisma.TransactionClient,
    productoPadreId: string,
    {
      nombre,
      unidadMedida,
      precioCosto,
      alicuotaIva,
      precioVenta,
      controlaVencimiento,
    }: Pick<
      EditarProductoDto,
      | 'nombre'
      | 'unidadMedida'
      | 'precioCosto'
      | 'alicuotaIva'
      | 'precioVenta'
      | 'controlaVencimiento'
    >,
    variantes: { id: string; precioVenta: number; precioPropio: boolean }[],
  ) {
    await tx.producto.updateMany({
      where: { productoPadreId },
      data: {
        nombre,
        unidadMedida,
        precioCosto,
        alicuotaIva,
        controlaVencimiento,
        precioVenta,
        precioPropio: false,
      },
    });
    for (const { id, precioVenta: propio } of variantes.filter(
      (v) => v.precioPropio,
    )) {
      await tx.producto.update({
        where: { id },
        data: { precioVenta: propio, precioPropio: true },
      });
    }
  }
}
