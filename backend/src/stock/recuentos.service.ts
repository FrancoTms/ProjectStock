import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  autorDe,
  registrarActividad,
} from '../auditoria/registrar-actividad.js';
import {
  buscarCategoria,
  nombreCompletoCategoria,
} from '../categorias/categorias.js';
import {
  type EstadoRecuento,
  Prisma,
  type UnidadMedida,
} from '../generated/prisma/client.js';
import { PermisosService } from '../permisos/permisos.service.js';
import { ControlPlanService } from '../planes/control-plan.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { coincide, POR_PAGINA } from '../productos/busqueda.js';
import type { BuscarCodigoDto } from '../productos/dto/buscar-codigo.dto.js';
import { buscarPorCodigo } from '../productos/por-codigo.js';
import { errorDeCantidad, textoConUnidad } from '../productos/unidades.js';
import { conVariante } from '../productos/variantes.js';
import { AccesoSucursalesService } from '../sucursales/acceso-sucursales.service.js';
import { ESTA_ANULADO } from './anulaciones.js';
import { STOCK_MAXIMO } from './dto/ajustar-stock.dto.js';
import type {
  BuscarParaContarDto,
  ContarDto,
  FinalizarRecuentoDto,
  IniciarRecuentoDto,
  ListarAContarDto,
  ListarRecuentosDto,
} from './dto/recuentos.dto.js';
import {
  bloquearStock,
  productoNoDisponible,
} from './registrar-movimientos.js';
import { claveDeUbicacion } from './ubicaciones.js';

// Los que se ofrecen al buscar: si no aparece, se escribe algo más.
const MAXIMO_BUSQUEDA = 10;
// Cuántos productos se guardan en cada consulta al iniciarlo.
const POR_TANDA = 2000;

const DATOS = {
  id: true,
  alcance: true,
  categoria: true,
  estado: true,
  ocultarStock: true,
  iniciadoPor: true,
  creadoEn: true,
  cerradoPor: true,
  cerradoEn: true,
  resueltoPor: true,
  resueltoEn: true,
  sucursal: { select: { id: true, nombre: true } },
} satisfies Prisma.RecuentoSelect;

// Los que se cuentan: el que agrupa variantes no lleva stock.
const SE_CUENTAN = {
  activo: true,
  conVariantes: false,
} satisfies Prisma.ProductoWhereInput;

type FilaAContar = {
  id: string;
  sku: string;
  nombre: string;
  variante: string | null;
  unidadMedida: UnidadMedida;
  contado: Prisma.Decimal | null;
  stockAlContar: Prisma.Decimal | null;
  contadoEn: Date | null;
  agregado: boolean | number;
  recontar: boolean | number;
  hay: Prisma.Decimal;
  costo: Prisma.Decimal | null;
  // En la sucursal del recuento (HU-02-43). No es una cantidad: se ve aunque se oculte.
  ubicacion: string | null;
  // Llega como 0 o 1.
  ajustado: number;
};

// Contar lo que hay en una sucursal (HU-02-33). Lo que se cuenta queda guardado en el
// momento, así se puede seguir después y entre varias personas. No mueve stock: las
// diferencias se ajustan al aprobarlo, en RevisionRecuentosService (HU-02-34).
@Injectable()
export class RecuentosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly acceso: AccesoSucursalesService,
    private readonly permisos: PermisosService,
    private readonly controlPlan: ControlPlanService,
  ) {}

  // Primero los últimos.
  async listar(
    negocioId: string,
    usuarioId: string,
    { estado, pagina: pedida }: ListarRecuentosDto,
  ) {
    const db = this.prisma.deEmpresa(negocioId);
    const sucursales = await this.acceso.paraConsultar(usuarioId);
    const where = {
      sucursalId: { in: sucursales },
      ...(estado && { estado }),
    };
    const total = await db.recuento.count({ where });
    const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
    // Si quedaron menos páginas que la pedida, se muestra la última.
    const pagina = Math.min(pedida ?? 1, paginas);
    const recuentos = await db.recuento.findMany({
      where,
      orderBy: [{ creadoEn: 'desc' }, { id: 'desc' }],
      skip: (pagina - 1) * POR_PAGINA,
      take: POR_PAGINA,
      select: { ...DATOS, _count: { select: { items: true } } },
    });
    const contados = await db.recuentoItem.groupBy({
      by: ['recuentoId'],
      where: {
        recuentoId: { in: recuentos.map((r) => r.id) },
        contado: { not: null },
      },
      _count: true,
    });
    const porRecuento = new Map(contados.map((c) => [c.recuentoId, c._count]));
    return {
      recuentos: recuentos.map(({ _count, ...datos }) => ({
        ...datos,
        productos: _count.items,
        contados: porRecuento.get(datos.id) ?? 0,
      })),
      total,
      pagina,
      paginas,
    };
  }

  // Qué se puede contar, con cuántos productos entran en cada opción.
  async opciones(negocioId: string) {
    const db = this.prisma.deEmpresa(negocioId);
    const [total, categorias, cantidades] = await Promise.all([
      db.producto.count({ where: SE_CUENTAN }),
      db.categoria.findMany({
        select: {
          id: true,
          nombre: true,
          categoriaPadreId: true,
          categoriaPadre: { select: { nombre: true } },
        },
      }),
      // En las variantes, la categoría es la del producto que las agrupa.
      db.$queryRaw<{ id: string; cuantos: bigint }[]>`
        SELECT p.categoria_id AS id, COUNT(*) AS cuantos
        FROM productos v
        JOIN productos p ON p.id = COALESCE(v.producto_padre_id, v.id)
        WHERE v.negocio_id = ${negocioId} AND v.activo = true
          AND v.con_variantes = false AND p.categoria_id IS NOT NULL
        GROUP BY p.categoria_id`,
    ]);
    const propios = new Map(cantidades.map((c) => [c.id, Number(c.cuantos)]));
    return {
      total,
      categorias: categorias
        .map((categoria) => ({
          id: categoria.id,
          nombre: nombreCompletoCategoria(categoria),
          // Una principal incluye los de sus subcategorías.
          productos: categorias
            .filter(
              (c) =>
                c.id === categoria.id || c.categoriaPadreId === categoria.id,
            )
            .reduce((suma, c) => suma + (propios.get(c.id) ?? 0), 0),
        }))
        .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')),
    };
  }

  // Para elegir de a uno. Sin cuánto hay: puede no tener que verlo quien cuenta.
  async productos(negocioId: string, { buscar }: BuscarParaContarDto) {
    // Por el SKU del producto que las agrupa aparecen todas sus variantes.
    const filtro = buscar
      ? Prisma.sql`AND ((${coincide(buscar, 'v')}) OR (${coincide(buscar, 'p')}))`
      : Prisma.empty;
    return this.prisma.deEmpresa(negocioId).$queryRaw<
      {
        id: string;
        sku: string;
        nombre: string;
        variante: string | null;
        unidadMedida: UnidadMedida;
      }[]
    >(Prisma.sql`
      SELECT v.id, v.sku, v.nombre, v.variante, v.unidad_medida AS unidadMedida
      FROM productos v
      JOIN productos p ON p.id = COALESCE(v.producto_padre_id, v.id)
      WHERE v.negocio_id = ${negocioId} AND v.activo = true
        AND v.con_variantes = false ${filtro}
      ORDER BY p.nombre, p.id, v.orden_variante, v.id
      LIMIT ${MAXIMO_BUSQUEDA}`);
  }

  // El que se escaneó, para sumarlo a la selección.
  async porCodigo(negocioId: string, { codigo }: BuscarCodigoDto) {
    const producto = await buscarPorCodigo(
      this.prisma.deEmpresa(negocioId),
      codigo,
    );
    exigirQueSeCuente(producto);
    const { id, sku, nombre, variante, unidadMedida } = producto;
    return { id, sku, nombre, variante, unidadMedida };
  }

  // Arma la lista de productos a contar. Lo que se cree después no entra solo: se suma
  // al escanearlo.
  async iniciar(
    negocioId: string,
    actorId: string,
    {
      sucursalId,
      alcance,
      categoriaId,
      productoIds,
      ocultarStock,
      observacion,
    }: IniciarRecuentoDto,
  ) {
    await this.acceso.exigirParaOperar(actorId, [sucursalId]);

    // conCupo() atiende de a uno los cambios del catálogo y los recuentos que se inician.
    return this.controlPlan.conCupo(
      negocioId,
      [],
      async (tx) => {
        const sucursal = await bloquearSucursal(tx, negocioId, sucursalId);
        const categoria =
          alcance === 'CATEGORIA'
            ? await buscarCategoria(tx, categoriaId!)
            : null;
        const deLaCategoria = categoria && {
          categoria: {
            OR: [{ id: categoria.id }, { categoriaPadreId: categoria.id }],
          },
        };
        const productos = await tx.producto.findMany({
          where: {
            ...SE_CUENTAN,
            ...(alcance === 'SELECCION' && { id: { in: productoIds } }),
            ...(deLaCategoria && {
              // En las variantes, la categoría es la del producto que las agrupa.
              OR: [deLaCategoria, { productoPadre: deLaCategoria }],
            }),
          },
          select: { id: true },
        });
        if (alcance === 'SELECCION') {
          if (productos.length !== productoIds!.length) {
            throw productoNoDisponible();
          }
        } else if (!productos.length) {
          throw new ConflictException(
            categoria
              ? 'Esa categoría no tiene productos activos para contar'
              : 'Todavía no hay productos activos para contar',
          );
        }
        const ids = productos.map((p) => p.id);
        await exigirSinOtroRecuento(tx, sucursal, ids);

        const nombreCategoria = categoria && nombreCompletoCategoria(categoria);
        const { id } = await tx.recuento.create({
          data: {
            negocioId,
            sucursalId,
            alcance,
            categoria: nombreCategoria,
            ocultarStock,
            observacion,
            iniciadoPorId: actorId,
            iniciadoPor: await autorDe(tx, negocioId, actorId),
          },
          select: { id: true },
        });
        for (let desde = 0; desde < ids.length; desde += POR_TANDA) {
          await tx.recuentoItem.createMany({
            data: ids
              .slice(desde, desde + POR_TANDA)
              .map((productoId) => ({ recuentoId: id, productoId, negocioId })),
          });
        }
        await registrarActividad(tx, negocioId, {
          accion: 'recuento.iniciar',
          usuarioId: actorId,
          entidadId: id,
          entidad: sucursal.nombre,
          despues: {
            categoria: nombreCategoria,
            productosAContar: ids.length,
            observacion,
          },
        });
        return { id };
      },
      30_000,
    );
  }

  // Con cuánto se avanzó, qué diferencias hay y qué puede hacer quien lo mira.
  async ver(negocioId: string, usuarioId: string, id: string) {
    const { recuento, disponibles } = await this.buscar(
      negocioId,
      usuarioId,
      id,
    );
    const db = this.prisma.deEmpresa(negocioId);
    const [productos, contados, { veStock, veCosto, aprueba }] =
      await Promise.all([
        db.recuentoItem.count({ where: { recuentoId: id } }),
        db.recuentoItem.count({
          where: { recuentoId: id, contado: { not: null } },
        }),
        this.loQueVe(usuarioId, recuento),
      ]);
    const opera = disponibles.some(
      (s) => s.id === recuento.sucursal.id && !s.soloConsulta,
    );
    return {
      ...recuento,
      productos,
      contados,
      veStock,
      // null = todavía no se terminó de contar, o no las puede ver.
      diferencias:
        veStock && seRevisa(recuento)
          ? await this.diferencias(negocioId, recuento, veCosto)
          : null,
      puedeContar: recuento.estado === 'EN_CURSO' && opera,
      puedeResolver: recuento.estado === 'FINALIZADO' && opera && aprueba,
    };
  }

  // Cuántos productos no coinciden y, para quien ve los costos, cuánto valen.
  private async diferencias(
    negocioId: string,
    recuento: RecuentoBuscado,
    veCosto: boolean,
  ) {
    const costo = costoDe(recuento);
    const [suma] = await this.prisma.deEmpresa(negocioId).$queryRaw<
      {
        faltan: bigint;
        sobran: bigint;
        ajustados: bigint;
        sinCosto: bigint;
        valorFaltante: Prisma.Decimal;
        valorSobrante: Prisma.Decimal;
      }[]
    >(Prisma.sql`
      SELECT COUNT(IF(d.diferencia < 0, 1, NULL)) AS faltan,
        COUNT(IF(d.diferencia > 0, 1, NULL)) AS sobran,
        COUNT(IF(d.ajustado, 1, NULL)) AS ajustados,
        COUNT(IF(d.costo IS NULL, 1, NULL)) AS sinCosto,
        COALESCE(SUM(IF(d.diferencia < 0, -d.valor, 0)), 0) AS valorFaltante,
        COALESCE(SUM(IF(d.diferencia > 0, d.valor, 0)), 0) AS valorSobrante
      FROM (
        SELECT ${DIFERENCIA} AS diferencia, ${costo} AS costo,
          ROUND(${DIFERENCIA} * ${costo}, 2) AS valor,
          ${ajustadoDespues(negocioId, recuento)} AS ajustado
        FROM recuento_items i
        JOIN productos v ON v.id = i.producto_id
        WHERE i.negocio_id = ${negocioId} AND i.recuento_id = ${recuento.id}
          AND ${DIFERENCIA} <> 0
      ) d`);
    return {
      faltan: Number(suma.faltan),
      sobran: Number(suma.sobran),
      ajustados: Number(suma.ajustados),
      ...(veCosto && {
        sinCosto: Number(suma.sinCosto),
        valorFaltante: suma.valorFaltante,
        valorSobrante: suma.valorSobrante,
      }),
    };
  }

  // Los productos del recuento, con lo que se contó de cada uno.
  async aContar(
    negocioId: string,
    usuarioId: string,
    id: string,
    { buscar, avance, orden, pagina: pedida }: ListarAContarDto,
  ) {
    const { recuento } = await this.buscar(negocioId, usuarioId, id);
    const filtros = [Prisma.sql`TRUE`];
    if (buscar) {
      const enSucursal = [recuento.sucursal.id];
      filtros.push(
        Prisma.sql`((${coincide(buscar, 'v', enSucursal)}) OR (${coincide(buscar, 'p')}))`,
      );
    }
    if (avance === 'SIN_CONTAR') filtros.push(Prisma.sql`i.contado IS NULL`);
    if (avance === 'CONTADOS') filtros.push(Prisma.sql`i.contado IS NOT NULL`);
    if (avance === 'CON_DIFERENCIA' || avance === 'AJUSTADOS') {
      // El filtro solo ya diría cuáles no coinciden.
      const { veStock } = await this.loQueVe(usuarioId, recuento);
      if (!veStock) throw stockOculto();
      filtros.push(Prisma.sql`${DIFERENCIA} <> 0`);
      if (avance === 'AJUSTADOS') {
        filtros.push(ajustadoDespues(negocioId, recuento));
      }
    }
    const where = Prisma.join(filtros, ' AND ');

    const db = this.prisma.deEmpresa(negocioId);
    const [{ cuantos }] = await db.$queryRaw<{ cuantos: bigint }[]>(Prisma.sql`
      SELECT COUNT(*) AS cuantos ${desdeItems(negocioId, recuento)}
      WHERE i.negocio_id = ${negocioId} AND i.recuento_id = ${id} AND ${where}`);
    const total = Number(cuantos);
    const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
    const pagina = Math.min(pedida ?? 1, paginas);
    return {
      productos: await this.filas(
        db,
        negocioId,
        usuarioId,
        recuento,
        where,
        (pagina - 1) * POR_PAGINA,
        orden === 'ubicacion',
      ),
      total,
      pagina,
      paginas,
    };
  }

  // Suma 1 al producto que se escaneó (HU-02-20) o, si el código es de una presentación, lo
  // que trae (HU-02-09). Si no estaba en la lista, lo agrega.
  async escanear(
    negocioId: string,
    actorId: string,
    id: string,
    { codigo }: BuscarCodigoDto,
  ) {
    const { recuento } = await this.buscarParaContar(negocioId, actorId, id);
    const db = this.prisma.deEmpresa(negocioId);
    const producto = await buscarPorCodigo(db, codigo);
    const enLista = await db.recuentoItem.count({
      where: { recuentoId: id, productoId: producto.id },
    });
    // Los de la lista se cuentan aunque los hayan desactivado después: siguen ahí.
    if (!enLista) exigirQueSeCuente(producto);

    const sumar = async (tx: Prisma.TransactionClient) => {
      const hay = await this.bloquear(tx, negocioId, recuento, producto.id);
      const item = await tx.recuentoItem.findFirst({
        where: { recuentoId: id, productoId: producto.id },
        select: { contado: true },
      });
      if (!item) {
        await exigirSinOtroRecuento(tx, recuento.sucursal, [producto.id]);
        await tx.recuentoItem.createMany({
          data: [
            {
              recuentoId: id,
              productoId: producto.id,
              negocioId,
              agregado: true,
            },
          ],
        });
      }
      const contado = (item?.contado ?? new Prisma.Decimal(0)).plus(
        producto.unidades,
      );
      if (contado.gt(STOCK_MAXIMO)) {
        throw new ConflictException('La cantidad contada es demasiado alta');
      }
      await this.guardar(tx, negocioId, actorId, id, producto.id, contado, hay);
      return !item;
    };
    // Al agregar uno, conCupo() evita que entre a la vez en dos recuentos.
    const agregado = enLista
      ? await db.$transaction(sumar)
      : await this.controlPlan.conCupo(negocioId, [], sumar);
    const fila = await this.fila(negocioId, actorId, recuento, producto.id);
    return { producto: fila, agregado, presentacion: producto.presentacion };
  }

  // La cantidad que se escribió a mano, o null para borrar lo contado. Uno que se había
  // agregado al escanearlo, al borrarlo sale de la lista.
  async contar(
    negocioId: string,
    actorId: string,
    id: string,
    productoId: string,
    { cantidad, anterior }: ContarDto,
  ) {
    const { recuento } = await this.buscarParaContar(negocioId, actorId, id);
    const db = this.prisma.deEmpresa(negocioId);
    await db.$transaction(async (tx) => {
      const hay = await this.bloquear(tx, negocioId, recuento, productoId);
      const item = await tx.recuentoItem.findFirst({
        where: { recuentoId: id, productoId },
        select: {
          contado: true,
          agregado: true,
          producto: { select: { unidadMedida: true } },
        },
      });
      if (!item) throw new NotFoundException('No encontrado');
      const { unidadMedida } = item.producto;
      const igual =
        anterior === null
          ? item.contado === null
          : !!item.contado?.equals(anterior);
      if (!igual) throw loContoOtro(item.contado, unidadMedida);

      if (cantidad === null) {
        await tx.recuentoContador.deleteMany({
          where: { recuentoId: id, productoId },
        });
        if (item.agregado) {
          await tx.recuentoItem.deleteMany({
            where: { recuentoId: id, productoId },
          });
        } else {
          await tx.recuentoItem.updateMany({
            where: { recuentoId: id, productoId },
            data: { contado: null, stockAlContar: null, contadoEn: null },
          });
        }
        return;
      }
      const error = errorDeCantidad(unidadMedida, cantidad);
      if (error) throw new BadRequestException(error);
      await this.guardar(tx, negocioId, actorId, id, productoId, cantidad, hay);
    });
    // null = ya no está en la lista.
    return {
      producto: await this.fila(negocioId, actorId, recuento, productoId),
    };
  }

  // Los que quedan sin contar se avisan antes: hay que confirmar que se dejan así.
  async finalizar(
    negocioId: string,
    actorId: string,
    id: string,
    { aunqueFalten }: FinalizarRecuentoDto,
  ) {
    await this.cerrar(negocioId, actorId, id, 'FINALIZADO', aunqueFalten);
  }

  // Se empezó por error o no se va a terminar. Lo contado queda, pero no se usa.
  async cancelar(negocioId: string, actorId: string, id: string) {
    await this.cerrar(negocioId, actorId, id, 'CANCELADO');
  }

  private async cerrar(
    negocioId: string,
    actorId: string,
    id: string,
    estado: Extract<EstadoRecuento, 'FINALIZADO' | 'CANCELADO'>,
    aunqueFalten = false,
  ) {
    const { recuento } = await this.buscarParaContar(negocioId, actorId, id);
    await this.prisma.deEmpresa(negocioId).$transaction(async (tx) => {
      // Espera a lo que se esté contando en este momento.
      await exigirEnCurso(tx, negocioId, id, Prisma.sql`FOR UPDATE`);
      const [productos, sinContar] = await Promise.all([
        tx.recuentoItem.count({ where: { recuentoId: id } }),
        tx.recuentoItem.count({ where: { recuentoId: id, contado: null } }),
      ]);
      if (estado === 'FINALIZADO') {
        if (sinContar === productos) {
          throw new ConflictException(
            'Todavía no se contó ningún producto: contá al menos uno o cancelá el recuento',
          );
        }
        if (sinContar && !aunqueFalten) {
          throw new ConflictException({
            statusCode: 409,
            error: 'Conflict',
            codigo: 'PRODUCTOS_SIN_CONTAR',
            sinContar,
            message:
              sinContar === 1
                ? 'Queda 1 producto sin contar'
                : `Quedan ${sinContar} productos sin contar`,
          });
        }
      }
      await tx.recuento.update({
        where: { id },
        data: {
          estado,
          cerradoPorId: actorId,
          cerradoPor: await autorDe(tx, negocioId, actorId),
          cerradoEn: new Date(),
        },
      });
      await registrarActividad(tx, negocioId, {
        accion:
          estado === 'FINALIZADO' ? 'recuento.finalizar' : 'recuento.cancelar',
        usuarioId: actorId,
        entidadId: id,
        entidad: recuento.sucursal.nombre,
        despues: {
          categoria: recuento.categoria,
          productosContados: productos - sinContar,
          productosSinContar: sinContar,
        },
      });
    });
  }

  // Uno de otra sucursal responde igual que uno que no existe.
  private async buscar(negocioId: string, usuarioId: string, id: string) {
    const disponibles = await this.acceso.disponibles(usuarioId);
    const recuento = await this.prisma.deEmpresa(negocioId).recuento.findFirst({
      where: { id, sucursalId: { in: disponibles.map((s) => s.id) } },
      select: { ...DATOS, observacion: true },
    });
    if (!recuento) throw new NotFoundException('No encontrado');
    return { recuento, disponibles };
  }

  // Lo aprueba o lo descarta quien puede aprobar y ve la cantidad del sistema: a ciegas
  // no se revisa.
  async buscarParaRevisar(negocioId: string, usuarioId: string, id: string) {
    const { recuento } = await this.buscarParaContar(negocioId, usuarioId, id);
    const { veStock } = await this.loQueVe(usuarioId, {
      ...recuento,
      // Si justo cambió de estado, eso se controla después, con el recuento bloqueado.
      estado: 'FINALIZADO',
    });
    if (!veStock) throw stockOculto();
    return recuento;
  }

  private async buscarParaContar(
    negocioId: string,
    usuarioId: string,
    id: string,
  ) {
    const encontrado = await this.buscar(negocioId, usuarioId, id);
    await this.acceso.exigirParaOperar(usuarioId, [
      encontrado.recuento.sucursal.id,
    ]);
    return encontrado;
  }

  // Si se ocultó, no la ve nadie mientras se cuenta: quien cuenta puede ser también
  // quien aprueba. Después, solo quien aprueba.
  private async loQueVe(
    usuarioId: string,
    recuento: { ocultarStock: boolean; estado: EstadoRecuento },
  ) {
    const { permisos } = await this.permisos.delUsuario(usuarioId);
    const veStock =
      permisos.includes('stock.ver') &&
      (!recuento.ocultarStock ||
        (seRevisa(recuento) && permisos.includes('recuentos.aprobar')));
    return {
      veStock,
      veCosto: veStock && permisos.includes('costos.ver'),
      aprueba: veStock && permisos.includes('recuentos.aprobar'),
    };
  }

  // Siempre en este orden, para no trabarse con otra operación: el stock y el recuento.
  // El stock de un producto bloqueado atiende también de a una sus cuentas.
  private async bloquear(
    tx: Prisma.TransactionClient,
    negocioId: string,
    recuento: { id: string; sucursal: { id: string } },
    productoId: string,
  ) {
    const stock = await bloquearStock(tx, negocioId, recuento.sucursal.id, [
      productoId,
    ]);
    await exigirEnCurso(tx, negocioId, recuento.id, Prisma.sql`FOR SHARE`);
    return stock.get(productoId)!;
  }

  private async guardar(
    tx: Prisma.TransactionClient,
    negocioId: string,
    actorId: string,
    recuentoId: string,
    productoId: string,
    contado: Prisma.Decimal | number,
    stockAlContar: Prisma.Decimal,
  ) {
    await tx.recuentoItem.updateMany({
      where: { recuentoId, productoId },
      data: { contado, stockAlContar, contadoEn: new Date() },
    });
    await tx.recuentoContador.createMany({
      data: [
        {
          recuentoId,
          productoId,
          usuarioId: actorId,
          negocioId,
          autor: await autorDe(tx, negocioId, actorId),
        },
      ],
      // Ya había contado de este producto.
      skipDuplicates: true,
    });
  }

  private async fila(
    negocioId: string,
    usuarioId: string,
    recuento: RecuentoBuscado,
    productoId: string,
  ) {
    const [fila] = await this.filas(
      this.prisma.deEmpresa(negocioId),
      negocioId,
      usuarioId,
      recuento,
      Prisma.sql`i.producto_id = ${productoId}`,
      0,
    );
    return fila ?? null;
  }

  private async filas(
    db: ReturnType<PrismaService['deEmpresa']>,
    negocioId: string,
    usuarioId: string,
    recuento: RecuentoBuscado,
    where: Prisma.Sql,
    desde: number,
    porUbicacion = false,
  ) {
    // Los que no tienen, al final.
    const primero = porUbicacion
      ? Prisma.sql`s.ubicacion IS NULL, ${claveDeUbicacion(Prisma.sql`s.ubicacion`)},`
      : Prisma.empty;
    const filas = await db.$queryRaw<FilaAContar[]>(Prisma.sql`
      SELECT v.id, v.sku, v.nombre, v.variante, v.unidad_medida AS unidadMedida,
        i.contado, i.stock_al_contar AS stockAlContar, i.contado_en AS contadoEn,
        i.agregado, i.recontar, s.cantidad AS hay, s.ubicacion, ${costoDe(recuento)} AS costo,
        ${ajustadoDespues(negocioId, recuento)} AS ajustado
      ${desdeItems(negocioId, recuento)}
      WHERE i.negocio_id = ${negocioId} AND i.recuento_id = ${recuento.id}
        AND ${where}
      ORDER BY ${primero} p.nombre, p.id, v.orden_variante, v.id
      LIMIT ${POR_PAGINA} OFFSET ${desde}`);
    const [{ veStock, veCosto }, contadores] = await Promise.all([
      this.loQueVe(usuarioId, recuento),
      db.recuentoContador.findMany({
        where: {
          recuentoId: recuento.id,
          productoId: { in: filas.map((f) => f.id) },
        },
        orderBy: { autor: 'asc' },
        select: { productoId: true, autor: true },
      }),
    ]);
    return filas.map(
      ({
        stockAlContar,
        hay,
        agregado,
        recontar,
        costo,
        ajustado,
        ...fila
      }) => ({
        ...fila,
        agregado: !!agregado,
        recontar: !!recontar,
        contadores: contadores
          .filter((c) => c.productoId === fila.id)
          .map((c) => c.autor),
        // Lo que dice el sistema: al contarlo o, si falta, ahora. No viene si se oculta.
        ...(veStock && {
          stock: stockAlContar ?? (recuento.estado === 'EN_CURSO' ? hay : null),
        }),
        // Para revisarlo: lo que hay ahora, si se movió después de contarlo.
        ...(veStock &&
          recuento.estado === 'FINALIZADO' && { hay, ajustado: !!ajustado }),
        ...(veCosto && seRevisa(recuento) && { costo }),
      }),
    );
  }
}

type RecuentoBuscado = {
  id: string;
  estado: EstadoRecuento;
  ocultarStock: boolean;
  sucursal: { id: string };
};

// Ya se terminó de contar: se ven las diferencias.
const seRevisa = ({ estado }: { estado: EstadoRecuento }) =>
  estado !== 'EN_CURSO' && estado !== 'CANCELADO';

// Lo contado menos lo que decía el sistema en ese momento. Lo que se vendió o se movió
// después no la cambia. NULL = sin contar.
export const DIFERENCIA = Prisma.sql`(i.contado - i.stock_al_contar)`;

// Al aprobarlo queda el de ese momento; antes es el del producto.
const costoDe = ({ estado }: RecuentoBuscado) =>
  estado === 'APROBADO' ? Prisma.sql`i.costo` : Prisma.sql`v.precio_costo`;

// Si después de contarlo se corrigió con un ajuste o una merma, puede haber sido por esta
// misma diferencia: al aprobarlo se ajustaría dos veces. Una devolución es mercadería que entró.
// Lo que no llegó en una transferencia tampoco corrige nada: no estaba en la sucursal.
// Si esa corrección se anuló, es como si no se hubiera hecho; pero anular una anterior al
// conteo también corrige el stock.
export const ajustadoDespues = (
  negocioId: string,
  recuento: Pick<RecuentoBuscado, 'estado' | 'sucursal'>,
) =>
  recuento.estado === 'FINALIZADO'
    ? Prisma.sql`EXISTS (
        SELECT 1 FROM movimientos_stock m
        WHERE m.negocio_id = ${negocioId} AND m.producto_id = i.producto_id
          AND m.sucursal_id = ${recuento.sucursal.id}
          AND m.creado_en > i.contado_en
          AND (
            (m.tipo IN ('AJUSTE', 'MERMA') AND m.motivo <> 'DEVOLUCION'
              AND m.transferencia_id IS NULL
              AND NOT ${ESTA_ANULADO})
            OR EXISTS (
              SELECT 1 FROM movimientos_stock o
              WHERE o.id = m.anula_id AND o.creado_en <= i.contado_en)))`
    : Prisma.sql`FALSE`;

const stockOculto = () =>
  new ForbiddenException(
    'La cantidad del sistema está oculta para vos en este recuento',
  );

// i: el producto en el recuento; p: el que agrupa a v o, si no es una variante, el mismo.
const desdeItems = (negocioId: string, recuento: RecuentoBuscado) => Prisma.sql`
  FROM recuento_items i
  JOIN productos v ON v.id = i.producto_id AND v.negocio_id = ${negocioId}
  JOIN productos p ON p.id = COALESCE(v.producto_padre_id, v.id)
  JOIN stock s ON s.producto_id = v.id AND s.sucursal_id = ${recuento.sucursal.id}`;

function exigirQueSeCuente(producto: {
  nombre: string;
  variante: string | null;
  activo: boolean;
  conVariantes: boolean;
}) {
  if (producto.conVariantes) {
    throw new ConflictException(
      `${producto.nombre} tiene variantes: escaneá el código de la que querés contar`,
    );
  }
  if (!producto.activo) {
    throw new ConflictException(
      `${conVariante(producto)} está inactivo: para contarlo hay que reactivarlo`,
    );
  }
}

// Que no la desactiven mientras se inicia.
async function bloquearSucursal(
  tx: Prisma.TransactionClient,
  negocioId: string,
  sucursalId: string,
) {
  const [sucursal] = await tx.$queryRaw<{ id: string; nombre: string }[]>`
    SELECT id, nombre FROM sucursales
    WHERE id = ${sucursalId} AND negocio_id = ${negocioId}
      AND activa = true AND solo_consulta = false
    FOR SHARE`;
  if (sucursal) return sucursal;
  throw new ConflictException('La sucursal no está disponible: elegí otra');
}

async function exigirEnCurso(
  tx: Prisma.TransactionClient,
  negocioId: string,
  id: string,
  bloqueo: Prisma.Sql,
) {
  const [{ estado }] = await tx.$queryRaw<{ estado: EstadoRecuento }[]>(
    Prisma.sql`SELECT estado FROM recuentos
      WHERE id = ${id} AND negocio_id = ${negocioId} ${bloqueo}`,
  );
  if (estado === 'EN_CURSO') return;
  throw new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    codigo: 'RECUENTO_CERRADO',
    message:
      estado === 'CANCELADO'
        ? 'Este recuento se canceló'
        : 'Este recuento ya se finalizó',
  });
}

// Un producto no está en dos recuentos sin resolver de la misma sucursal: la diferencia
// se ajustaría dos veces.
async function exigirSinOtroRecuento(
  tx: Prisma.TransactionClient,
  sucursal: { id: string; nombre: string },
  productoIds: string[],
) {
  const pedidos = new Set(productoIds);
  const ocupados = (
    await tx.recuentoItem.findMany({
      where: {
        recuento: {
          sucursalId: sucursal.id,
          estado: { in: ['EN_CURSO', 'FINALIZADO'] },
        },
      },
      select: {
        productoId: true,
        recuentoId: true,
        recuento: { select: { estado: true } },
      },
    })
  ).filter((item) => pedidos.has(item.productoId));
  if (!ocupados.length) return;
  const cuales =
    pedidos.size === 1
      ? 'este producto'
      : ocupados.length === 1
        ? '1 de estos productos'
        : `${ocupados.length} de estos productos`;
  const [{ recuentoId, recuento }] = ocupados;
  throw new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    codigo: 'OTRO_RECUENTO_EN_CURSO',
    recuentoId,
    message:
      recuento.estado === 'EN_CURSO'
        ? `En ${sucursal.nombre} ya hay otro recuento en curso con ${cuales}: primero hay que terminarlo o cancelarlo`
        : `En ${sucursal.nombre} hay un recuento sin aprobar con ${cuales}: primero hay que aprobarlo o descartarlo`,
  });
}

const loContoOtro = (contado: Prisma.Decimal | null, unidad: UnidadMedida) =>
  new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    codigo: 'CONTEO_CAMBIO',
    contado,
    message: contado
      ? `Otra persona lo contó mientras tanto: ahora dice ${textoConUnidad(contado, unidad)}. Revisalo y volvé a guardar`
      : 'Otra persona borró lo contado mientras tanto. Revisalo y volvé a guardar',
  });
