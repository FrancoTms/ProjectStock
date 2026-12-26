import { createHash, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  PayloadTooLargeException,
} from '@nestjs/common';
import {
  registrarActividad,
  registrarActividades,
} from '../../auditoria/registrar-actividad.js';
import { elegirCategoria } from '../../categorias/categorias.js';
import { Prisma } from '../../generated/prisma/client.js';
import { elegirMarca } from '../../marcas/marcas.js';
import { PermisosService } from '../../permisos/permisos.service.js';
import { ControlPlanService } from '../../planes/control-plan.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { registrarMovimientos } from '../../stock/registrar-movimientos.js';
import { AccesoSucursalesService } from '../../sucursales/acceso-sucursales.service.js';
import { skuNumero, ultimoNumeroSku } from '../identificadores.js';
import { registrarPrecios } from '../registrar-precios.js';
import { abrirStockDeProductos } from '../stock-inicial.js';
import { clave } from '../variantes.js';
import { COLUMNAS, esSoloDeConsulta } from './columnas.js';
import type {
  ImportarProductosDto,
  RevisarImportacionDto,
} from './dto/importar-productos.dto.js';
import {
  type Accion,
  type CategoriaElegida,
  type Contexto,
  evaluarFilas,
  type FilaEvaluada,
  porTandas,
  type ProductoFinal,
  textoCategoria,
} from './evaluar.js';
import {
  type ArchivoLeido,
  desconocidas,
  leerArchivo,
  traeDatos,
} from './leer-archivo.js';
import {
  columnasSinPermiso,
  crearPlantilla,
  crearRechazadas,
} from './planillas-importacion.js';

export const ARCHIVO_MAXIMO = 5 * 1024 * 1024;
export const MENSAJE_ARCHIVO_GRANDE = 'El archivo no puede pesar más de 5 MB';

// Con el máximo de filas tarda varios segundos.
const TIEMPO_MAXIMO = 120_000;

const FILAS_POR_ALTA = 500;

// Lo que usa de lo que entrega multer.
export type ArchivoSubido = { buffer: Buffer; originalname: string };

type Preparado = {
  leido: ArchivoLeido;
  contexto: Contexto;
  avisos: string[];
};

type ParaGuardar = FilaEvaluada & { final: ProductoFinal; productoId: string };

// Importación de productos desde Excel o CSV (HU-02-15). El archivo no se guarda: se
// revisa, se muestra qué se haría con cada fila y se vuelve a mandar para confirmar.
@Injectable()
export class ImportacionProductosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly control: ControlPlanService,
    private readonly permisos: PermisosService,
    private readonly acceso: AccesoSucursalesService,
  ) {}

  async plantilla(actorId: string) {
    const { permisos } = await this.permisos.delUsuario(actorId);
    return crearPlantilla(permisos);
  }

  // No guarda nada.
  async revisar(
    negocioId: string,
    actorId: string,
    archivo: ArchivoSubido | undefined,
    dto: RevisarImportacionDto,
  ) {
    const preparado = await this.preparar(negocioId, actorId, archivo, dto);
    const filas = await evaluarFilas(
      this.prisma.deEmpresa(negocioId),
      preparado.leido.filas,
      preparado.contexto,
    );
    const importables = filas.filter((fila) => fila.final);
    const nuevas = importables.flatMap(({ final }) =>
      categoriasNuevas(final!.categoria),
    );
    return {
      ...(await this.respuesta(preparado, filas)),
      huella: huellaDe(archivo!, preparado.contexto, filas),
      avisos: preparado.avisos,
      categoriasNuevas: sinRepetir(nuevas),
      marcasNuevas: await this.marcasNuevas(negocioId, importables),
      filas: filas.map((fila) => ({
        numero: fila.numero,
        accion: fila.accion,
        nombre: fila.nombre,
        sku: fila.sku,
        cambios: fila.cambios,
        errores: fila.errores,
        advertencias: fila.advertencias,
        stock: fila.stock,
        unidadMedida: fila.final?.unidadMedida ?? null,
      })),
    };
  }

  // Guarda todas las filas válidas, o ninguna si algo falla. Si desde la revisión cambió
  // lo que se haría, se rechaza para volver a mostrarlo.
  async importar(
    negocioId: string,
    actorId: string,
    archivo: ArchivoSubido | undefined,
    { huella, ...dto }: ImportarProductosDto,
  ) {
    const preparado = await this.preparar(negocioId, actorId, archivo, dto);
    const { leido, contexto } = preparado;
    // conCupo() atiende de a uno los cambios del catálogo: lo que se evalúa acá sigue
    // valiendo al guardar.
    const filas = await this.control
      .conCupo(
        negocioId,
        [],
        async (tx) => {
          const evaluadas = await evaluarFilas(tx, leido.filas, contexto, true);
          if (huellaDe(archivo!, contexto, evaluadas) !== huella) {
            throw new ConflictException({
              statusCode: 409,
              error: 'Conflict',
              codigo: 'IMPORTACION_CAMBIO',
              message:
                'Los productos cambiaron desde que revisaste el archivo. No importamos nada: volvé a revisarlo',
            });
          }
          await this.guardar(tx, contexto, actorId, archivo!, evaluadas);
          return evaluadas;
        },
        TIEMPO_MAXIMO,
      )
      .catch(siHayCasiIguales);
    return this.respuesta(preparado, filas);
  }

  private async preparar(
    negocioId: string,
    actorId: string,
    archivo: ArchivoSubido | undefined,
    { existentes, sucursalId }: RevisarImportacionDto,
  ): Promise<Preparado> {
    if (!archivo?.buffer.length) {
      throw new BadRequestException('Elegí un archivo .xlsx o .csv');
    }
    if (archivo.buffer.length > ARCHIVO_MAXIMO) {
      throw new PayloadTooLargeException(MENSAJE_ARCHIVO_GRANDE);
    }
    const { permisos } = await this.permisos.delUsuario(actorId);
    if (sucursalId) await this.permisos.exigir(actorId, ['stock.ajustar']);
    const [sucursal] = sucursalId
      ? await this.acceso.exigirParaOperar(actorId, [sucursalId])
      : [null];

    const sinPermiso = columnasSinPermiso(permisos);
    const leido = await leerArchivo(archivo.buffer, [
      ...sinPermiso,
      ...(sucursal ? [] : (['stockInicial'] as const)),
    ]);
    const avisos: string[] = [];
    const sinUso = desconocidas(leido);
    const deConsulta = sinUso.filter(esSoloDeConsulta);
    if (deConsulta.length) {
      avisos.push(
        `Son solo para consultar y no se importan: ${deConsulta.join(', ')}. El stock de un producto nuevo va en la columna "${COLUMNAS.stockInicial.titulo}"; el de uno que ya se movió se cambia con un ajuste.`,
      );
    }
    const otras = sinUso.filter((titulo) => !esSoloDeConsulta(titulo));
    if (otras.length) {
      avisos.push(
        otras.length === 1
          ? `No reconocemos la columna "${otras[0]}": no se importa.`
          : `No reconocemos estas columnas y no se importan: ${otras.join(', ')}.`,
      );
    }
    for (const columna of sinPermiso) {
      if (!traeDatos(leido, columna)) continue;
      avisos.push(
        `No tenés permiso para cargar la columna "${COLUMNAS[columna].titulo}": no se importa.`,
      );
    }
    if (
      !sucursal &&
      !sinPermiso.includes('stockInicial') &&
      traeDatos(leido, 'stockInicial')
    ) {
      avisos.push(
        'El archivo trae stock inicial y no se va a cargar: si lo querés, elegí en qué sucursal.',
      );
    }
    return {
      leido,
      avisos,
      contexto: { negocioId, existentes, sucursal, permisos },
    };
  }

  private async respuesta(
    { leido, contexto }: Preparado,
    filas: FilaEvaluada[],
  ) {
    const cuantas = (accion: Accion) =>
      filas.filter((fila) => fila.accion === accion).length;
    const rechazadas = await crearRechazadas(leido, filas);
    return {
      resumen: {
        crear: cuantas('crear'),
        actualizar: cuantas('actualizar'),
        igual: cuantas('igual'),
        omitir: cuantas('omitir'),
        rechazar: cuantas('rechazar'),
        conStock: filas.filter((fila) => fila.stock).length,
        conAdvertencias: filas.filter((fila) => fila.advertencias.length)
          .length,
      },
      sucursal: contexto.sucursal?.nombre ?? null,
      // Un .xlsx en base64: después de importar ya no se podría volver a armar igual.
      rechazadas: rechazadas?.toString('base64') ?? null,
    };
  }

  private async marcasNuevas(negocioId: string, filas: FilaEvaluada[]) {
    const elegidas = sinRepetir(
      filas.flatMap(({ final }) => final!.marca ?? []),
    );
    if (!elegidas.length) return [];
    const existentes = await this.prisma.deEmpresa(negocioId).marca.findMany({
      select: { nombre: true },
    });
    const claves = new Set(existentes.map((m) => clave(m.nombre)));
    return elegidas.filter((marca) => !claves.has(clave(marca)));
  }

  private async guardar(
    tx: Prisma.TransactionClient,
    { negocioId, sucursal }: Contexto,
    actorId: string,
    archivo: ArchivoSubido,
    evaluadas: FilaEvaluada[],
  ) {
    const filas = evaluadas.flatMap((fila): ParaGuardar[] =>
      fila.final && fila.accion !== 'igual'
        ? [
            {
              ...fila,
              final: fila.final,
              productoId: fila.existente?.id ?? randomUUID(),
            },
          ]
        : [],
    );
    if (!filas.length) {
      throw new BadRequestException('No hay ninguna fila para importar');
    }
    const elegir = this.categoriasYMarcas(tx, negocioId, actorId);
    const actualizados = filas.filter((fila) => fila.existente);
    const nuevos = filas.filter((fila) => !fila.existente);

    for (const { productoId, final, cambios } of actualizados) {
      // Solo trae stock: el producto no cambia.
      if (!cambios.length) continue;
      const { codigosBarras: _, categoria, marca, ...datos } = final;
      await tx.producto.update({
        where: { id: productoId },
        // La fecha es la versión: cambia aunque solo se sume un código de barras.
        data: {
          ...datos,
          categoriaId: await elegir.categoria(categoria),
          marcaId: await elegir.marca(marca),
          actualizadoEn: new Date(),
        },
        select: { id: true },
      });
    }

    // Después de los que se actualizan, que pueden haber tomado uno con esta forma.
    const altas: Prisma.ProductoCreateManyInput[] = [];
    let numero = await this.ultimoSku(tx, negocioId, nuevos);
    for (const { productoId, final } of nuevos) {
      const { codigosBarras: _, categoria, marca, sku, ...datos } = final;
      altas.push({
        ...datos,
        id: productoId,
        negocioId,
        sku: sku ?? skuNumero(++numero),
        categoriaId: await elegir.categoria(categoria),
        marcaId: await elegir.marca(marca),
      });
    }
    await porTandas(
      altas,
      async (tanda) => {
        await tx.producto.createMany({ data: tanda });
        await abrirStockDeProductos(
          tx,
          negocioId,
          tanda.map((producto) => producto.id!),
        );
        return [];
      },
      FILAS_POR_ALTA,
    );
    await porTandas(
      filas.flatMap(({ productoId, final }) =>
        final.codigosBarras.map((codigo) => ({
          negocioId,
          productoId,
          codigo,
        })),
      ),
      async (tanda) => {
        await tx.codigoBarras.createMany({ data: tanda });
        return [];
      },
    );

    const movimientos = filas.flatMap(({ productoId, stock }) =>
      stock ? { productoId, cantidad: stock } : [],
    );
    if (sucursal) {
      await registrarMovimientos(tx, negocioId, {
        tipo: 'CARGA_INICIAL',
        sucursalId: sucursal.id,
        usuarioId: actorId,
        movimientos,
      });
    }

    const conCambios = actualizados.filter((fila) => fila.cambios.length);
    await registrarActividad(tx, negocioId, {
      accion: 'producto.importar',
      usuarioId: actorId,
      entidad: `${filas.length} ${filas.length === 1 ? 'producto' : 'productos'}`,
      despues: {
        archivo: nombreDe(archivo),
        productosCreados: nuevos.length || null,
        productosActualizados: conCambios.length || null,
        productosConStock: movimientos.length || null,
        sucursales: movimientos.length ? [sucursal!.nombre] : null,
      },
    });
    // De los que ya estaban, además, qué cambió en cada uno.
    await porTandas(conCambios, async (tanda) => {
      await registrarActividades(
        tx,
        negocioId,
        actorId,
        tanda.map(({ productoId, final, registro }) => ({
          accion: 'producto.editar',
          entidadId: productoId,
          entidad: final.nombre,
          ...registro,
        })),
      );
      await registrarPrecios(tx, negocioId, {
        origen: 'IMPORTACION',
        usuarioId: actorId,
        cambios: tanda.map(({ productoId, final, existente }) => ({
          productoId,
          antes: existente!,
          despues: {
            // Sin costo en el archivo, queda el que tenía.
            precioCosto: final.precioCosto ?? existente!.precioCosto,
            precioVenta: final.precioVenta,
          },
        })),
      });
      return [];
    });
  }

  // Las crea la primera vez que aparecen.
  private categoriasYMarcas(
    tx: Prisma.TransactionClient,
    negocioId: string,
    actorId: string,
  ) {
    const recordar = <T>(crear: (valor: T) => Promise<{ id: string }>) => {
      const ids = new Map<string, string>();
      return async (nombre: string, valor: T) => {
        const id = ids.get(clave(nombre)) ?? (await crear(valor)).id;
        ids.set(clave(nombre), id);
        return id;
      };
    };
    const marca = recordar((nombre: string) =>
      elegirMarca(tx, negocioId, actorId, nombre),
    );
    const categoria = recordar(
      async ({ id, nombre, padre }: CategoriaElegida) => {
        if (id) return { id };
        const principal =
          padre &&
          (await elegirCategoria(tx, negocioId, actorId, padre.nombre, null));
        return elegirCategoria(tx, negocioId, actorId, nombre, principal);
      },
    );
    return {
      marca: async (nombre?: string) =>
        nombre ? marca(nombre, nombre) : undefined,
      categoria: async (elegida?: CategoriaElegida) =>
        elegida ? categoria(textoCategoria(elegida), elegida) : undefined,
    };
  }

  // Los que vienen escritos en el archivo también cuentan: uno generado no los repite.
  private async ultimoSku(
    tx: Prisma.TransactionClient,
    negocioId: string,
    nuevos: ParaGuardar[],
  ) {
    const escritos = nuevos.map(({ final }) =>
      Number(/^P-(\d{1,9})$/i.exec(final.sku ?? '')?.[1] ?? 0),
    );
    return escritos.reduce(
      (mayor, numero) => Math.max(mayor, numero),
      await ultimoNumeroSku(tx, negocioId),
    );
  }
}

const sinRepetir = (nombres: string[]) => [
  ...new Map(nombres.map((nombre) => [clave(nombre), nombre])).values(),
];

const categoriasNuevas = (categoria: CategoriaElegida | undefined) => {
  if (!categoria || categoria.id) return [];
  const { padre } = categoria;
  return [
    ...(padre && !padre.id ? [padre.nombre] : []),
    textoCategoria(categoria),
  ];
};

// Cambia si cambia el archivo, lo que se eligió o lo que se haría con alguna fila.
const huellaDe = (
  { buffer }: ArchivoSubido,
  { existentes, sucursal }: Contexto,
  filas: FilaEvaluada[],
) =>
  createHash('sha256')
    .update(buffer)
    .update(
      JSON.stringify([
        existentes,
        sucursal?.id,
        filas.map((fila) => [
          fila.accion,
          fila.existente?.id,
          fila.cambios,
          fila.errores,
          fila.advertencias,
          fila.stock,
        ]),
      ]),
    )
    .digest('hex');

// Multer entrega el nombre en latin1.
const nombreDe = ({ originalname }: ArchivoSubido) =>
  Buffer.from(originalname, 'latin1').toString('utf8').slice(0, 150);

// La base iguala algunos símbolos que clave() distingue, como los emojis.
function siHayCasiIguales(error: unknown): never {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  ) {
    throw new ConflictException(
      'Hay SKU o códigos de barras casi iguales, dentro del archivo o con los productos que ya tenés: escribilos distinto. No importamos nada',
    );
  }
  throw error;
}
