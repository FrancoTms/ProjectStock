import { CAMPOS } from '../../auditoria/acciones.js';
import {
  diferencias,
  type Valores,
} from '../../auditoria/registrar-actividad.js';
import {
  DATOS_CATEGORIA,
  nombreCompletoCategoria,
} from '../../categorias/categorias.js';
import { Prisma, type UnidadMedida } from '../../generated/prisma/client.js';
import { DATOS_MARCA } from '../../marcas/marcas.js';
import type { CodigoPermiso } from '../../permisos/catalogo.js';
import { verificadorCorrecto } from '../codigos-barras.js';
import { MAX_CODIGOS } from '../dto/campos.js';
import { quedaBajoCosto } from '../precios.js';
import { ABREVIATURAS, errorDeCantidad } from '../unidades.js';
import { clave, conVariante } from '../variantes.js';
import { type Columna, COLUMNAS, LISTA_COLUMNAS } from './columnas.js';
import type { Existentes } from './dto/importar-productos.dto.js';
import type { FilaLeida } from './leer-archivo.js';

// Los valores que entran en una consulta: la base acepta hasta 65.535.
const TANDA = 1000;

const DATOS = {
  id: true,
  sku: true,
  nombre: true,
  descripcion: true,
  unidadMedida: true,
  precioCosto: true,
  precioVenta: true,
  alicuotaIva: true,
  activo: true,
  conVariantes: true,
  controlaVencimiento: true,
  variante: true,
  actualizadoEn: true,
  categoria: { select: { ...DATOS_CATEGORIA, categoriaPadreId: true } },
  marca: { select: DATOS_MARCA },
  codigosBarras: {
    where: { presentacionId: null },
    select: { codigo: true },
  },
  presentaciones: { select: { codigoBarras: { select: { codigo: true } } } },
} satisfies Prisma.ProductoSelect;

type Existente = Prisma.ProductoGetPayload<{ select: typeof DATOS }>;

// La que se escribió. id null = hay que crearla.
export type CategoriaElegida = {
  id: string | null;
  nombre: string;
  padre: { id: string | null; nombre: string } | null;
};

// Cómo queda el producto. undefined = no se toca.
export type ProductoFinal = {
  // Sin SKU, en uno nuevo se genera.
  sku?: string;
  nombre: string;
  descripcion?: string;
  unidadMedida: UnidadMedida;
  precioVenta: number;
  precioCosto?: number;
  alicuotaIva?: number;
  categoria?: CategoriaElegida;
  marca?: string;
  // Los que se suman: los que ya tenía quedan.
  codigosBarras: string[];
};

// igual = ya existe y no hay nada que cambiarle.
export type Accion = 'crear' | 'actualizar' | 'igual' | 'omitir' | 'rechazar';

type Cambio = { campo: string; antes: string | null; despues: string | null };

export type FilaEvaluada = {
  numero: number;
  accion: Accion;
  nombre: string | null;
  sku: string | null;
  // En los que se actualizan.
  cambios: Cambio[];
  errores: string[];
  // No frenan la fila.
  advertencias: string[];
  // Solo en las que se importan.
  final?: ProductoFinal;
  existente?: Existente;
  // Para el registro de actividad.
  registro?: { antes: Valores; despues: Valores };
  // null = sin stock inicial.
  stock: number | null;
};

export type Contexto = {
  negocioId: string;
  existentes: Existentes;
  // Dónde va el stock inicial; null = no se carga.
  sucursal: { id: string; nombre: string } | null;
  permisos: CodigoPermiso[];
};

export async function porTandas<T, R>(
  lista: T[],
  consultar: (tanda: T[]) => Promise<R[]>,
  tamano = TANDA,
) {
  const todos: R[] = [];
  for (let i = 0; i < lista.length; i += tamano) {
    todos.push(...(await consultar(lista.slice(i, i + tamano))));
  }
  return todos;
}

const unicos = <T>(lista: T[]) => [...new Set(lista)];

type Datos = Awaited<ReturnType<typeof buscarDatos>>;

// Todo lo que hace falta de la base para evaluar las filas. bloquear: para importar, que
// lo que se lee siga valiendo al guardar.
async function buscarDatos(
  db: Prisma.TransactionClient,
  filas: FilaLeida[],
  { negocioId, existentes, sucursal }: Contexto,
  bloquear: boolean,
) {
  const skus = unicos(filas.flatMap(({ datos }) => datos.sku ?? []));
  const codigos = unicos(
    filas.flatMap(({ datos }) => datos.codigosBarras ?? []),
  );
  const nombres = unicos(filas.flatMap(({ datos }) => datos.nombre ?? []));

  const conSku = await porTandas(skus, (tanda) =>
    db.producto.findMany({
      where: { sku: { in: tanda } },
      select: { id: true },
    }),
  );
  // Uno inactivo puede conservar el código que ahora usa otro: ahí no se lo busca.
  const conCodigo = await porTandas(codigos, (tanda) =>
    db.codigoBarras.findMany({
      where: { codigo: { in: tanda }, producto: { activo: true } },
      select: { codigo: true, productoId: true, presentacionId: true },
    }),
  );
  const ids = unicos([
    ...conSku.map((p) => p.id),
    ...conCodigo.map((c) => c.productoId),
  ]);
  const productos = await porTandas(ids, (tanda) =>
    db.producto.findMany({ where: { id: { in: tanda } }, select: DATOS }),
  );
  const porId = new Map(productos.map((p) => [p.id, p]));
  const porSku = new Map(productos.map((p) => [clave(p.sku), p]));
  const porCodigo = new Map(
    conCodigo.flatMap(({ codigo, productoId }) => {
      const producto = porId.get(productoId);
      return producto ? [[clave(codigo), producto] as const] : [];
    }),
  );
  // Los de un bulto (HU-02-09) no identifican al producto suelto.
  const dePresentacion = new Set(
    conCodigo.filter((c) => c.presentacionId).map((c) => clave(c.codigo)),
  );
  const conNombre = await porTandas(nombres, (tanda) =>
    db.producto.findMany({
      where: { nombre: { in: tanda }, productoPadreId: null },
      select: { nombre: true },
    }),
  );
  const categorias = await db.categoria.findMany({
    select: { id: true, nombre: true, categoriaPadreId: true },
  });
  const marcas = await db.marca.findMany({ select: DATOS_MARCA });

  // Los que ya se movieron, y dónde. Solo hace falta para el stock inicial y para
  // cambiar la unidad.
  const porMover = filas.flatMap(({ datos }) => {
    const producto =
      (datos.sku && porSku.get(clave(datos.sku))) ||
      datos.codigosBarras?.map((c) => porCodigo.get(clave(c))).find(Boolean);
    const importa =
      producto &&
      existentes === 'actualizar' &&
      ((sucursal && datos.stockInicial) ||
        (datos.unidadMedida && datos.unidadMedida !== producto.unidadMedida));
    return importa ? producto.id : [];
  });
  return {
    porSku,
    porCodigo,
    dePresentacion,
    nombres: new Set(conNombre.map((p) => clave(p.nombre))),
    categorias,
    marcas: new Map(marcas.map((m) => [clave(m.nombre), m])),
    ...(await buscarMovidos(db, negocioId, unicos(porMover), bloquear)),
  };
}

// El stock se bloquea primero, como en los movimientos: si entra uno a la vez, o se lo ve
// acá o espera.
async function buscarMovidos(
  db: Prisma.TransactionClient,
  negocioId: string,
  productoIds: string[],
  bloquear: boolean,
) {
  const movidos = new Map<string, string[]>();
  const limites = new Map<string, number[]>();
  if (!productoIds.length) return { movidos, limites };
  const ids = Prisma.join(productoIds);
  const filas = await db.$queryRaw<
    {
      productoId: string;
      minimo: Prisma.Decimal | null;
      maximo: Prisma.Decimal | null;
    }[]
  >(Prisma.sql`
    SELECT producto_id AS productoId, stock_minimo AS minimo, stock_maximo AS maximo
    FROM stock
    WHERE negocio_id = ${negocioId} AND producto_id IN (${ids})
    ORDER BY producto_id, sucursal_id
    ${bloquear ? Prisma.sql`FOR UPDATE` : Prisma.empty}`);
  for (const { productoId, minimo, maximo } of filas) {
    const propios = [minimo, maximo].flatMap((v) => (v ? Number(v) : []));
    limites.set(productoId, [...(limites.get(productoId) ?? []), ...propios]);
  }
  const movimientos = await db.$queryRaw<
    { productoId: string; sucursalId: string }[]
  >(Prisma.sql`
    SELECT DISTINCT producto_id AS productoId, sucursal_id AS sucursalId
    FROM movimientos_stock
    WHERE negocio_id = ${negocioId} AND producto_id IN (${ids})
    ${bloquear ? Prisma.sql`FOR SHARE` : Prisma.empty}`);
  for (const { productoId, sucursalId } of movimientos) {
    movidos.set(productoId, [...(movidos.get(productoId) ?? []), sucursalId]);
  }
  return { movidos, limites };
}

// Qué se haría con cada fila (HU-02-15). La usan la revisión y la importación, así lo
// que se confirma es lo que se vio.
export async function evaluarFilas(
  db: Prisma.TransactionClient,
  filas: FilaLeida[],
  contexto: Contexto,
  bloquear = false,
): Promise<FilaEvaluada[]> {
  const datos = await buscarDatos(db, filas, contexto, bloquear);
  // En qué fila apareció cada uno, para no repetirlos dentro del archivo.
  const vistos = {
    skus: new Map<string, number>(),
    codigos: new Map<string, number>(),
    productos: new Map<string, number>(),
    nombres: new Map<string, number>(),
  };
  return filas.map((fila) => evaluarFila(fila, datos, vistos, contexto));
}

function evaluarFila(
  { numero, datos: d, ilegibles, errores: deLectura }: FilaLeida,
  datos: Datos,
  vistos: Record<
    'skus' | 'codigos' | 'productos' | 'nombres',
    Map<string, number>
  >,
  { existentes, sucursal, permisos }: Contexto,
): FilaEvaluada {
  const codigos = d.codigosBarras ?? [];
  const delSku = d.sku ? datos.porSku.get(clave(d.sku)) : undefined;
  const deCodigos = codigos.flatMap((codigo) => {
    const producto = datos.porCodigo.get(clave(codigo));
    return producto ? { codigo, producto } : [];
  });
  const existente =
    delSku ??
    deCodigos.find((c) => !datos.dePresentacion.has(clave(c.codigo)))?.producto;
  const errores = [...deLectura];
  const advertencias: string[] = [];
  const base = {
    numero,
    nombre: d.nombre ?? (existente ? conVariante(existente) : null),
    sku: d.sku ?? existente?.sku ?? null,
    cambios: [],
    errores,
    advertencias,
    stock: null,
  };
  if (existente && existentes === 'omitir') {
    return { ...base, accion: 'omitir', errores: [] };
  }

  // ── Repetidos ──
  const repetido = (
    mapa: Map<string, number>,
    valor: string,
    mensaje: (otra: number) => string,
  ) => {
    const otra = mapa.get(valor);
    if (otra === undefined) mapa.set(valor, numero);
    else errores.push(mensaje(otra));
    return otra !== undefined;
  };
  const skuRepetido =
    !!d.sku &&
    repetido(
      vistos.skus,
      clave(d.sku),
      (otra) => `El SKU ${d.sku} ya está en la fila ${otra}`,
    );
  let codigoRepetido = false;
  for (const codigo of codigos) {
    codigoRepetido =
      repetido(
        vistos.codigos,
        clave(codigo),
        (otra) => `El código de barras ${codigo} ya está en la fila ${otra}`,
      ) || codigoRepetido;
  }
  if (existente && !skuRepetido && !codigoRepetido) {
    repetido(
      vistos.productos,
      existente.id,
      (otra) => `Es el mismo producto que el de la fila ${otra}`,
    );
  }
  const ajeno = deCodigos.find(
    (c) =>
      c.producto.id !== existente?.id ||
      datos.dePresentacion.has(clave(c.codigo)),
  );
  if (ajeno) {
    errores.push(
      `El código de barras ${ajeno.codigo} ya lo usa ${datos.dePresentacion.has(clave(ajeno.codigo)) ? 'una presentación de ' : ''}"${conVariante(ajeno.producto)}" (SKU ${ajeno.producto.sku})`,
    );
  }
  // Uno inactivo no está en porCodigo, pero sus códigos tampoco se repiten.
  const propio = existente?.presentaciones
    .flatMap((p) => p.codigoBarras?.codigo ?? [])
    .find((codigo) => codigos.some((c) => clave(c) === clave(codigo)));
  if (propio && !ajeno) {
    errores.push(
      `El código de barras ${propio} ya lo usa una presentación del producto`,
    );
  }
  if (existente?.conVariantes || existente?.variante) {
    errores.push(
      `"${conVariante(existente)}" ${existente.variante ? 'es una variante' : 'tiene variantes'}: se edita desde Productos`,
    );
    return { ...base, accion: 'rechazar' };
  }

  // ── Datos ──
  const falta = (columna: Columna) => {
    if (!ilegibles.includes(columna)) {
      errores.push(`Falta completar "${COLUMNAS[columna].titulo}"`);
    }
  };
  if (!existente) {
    for (const columna of LISTA_COLUMNAS) {
      if (COLUMNAS[columna].obligatoria && d[columna] === undefined) {
        falta(columna);
      }
    }
  }
  const nombre = d.nombre ?? existente?.nombre;
  const unidadMedida = d.unidadMedida ?? existente?.unidadMedida;
  const precioVenta =
    d.precioVenta ?? (existente && Number(existente.precioVenta));

  const tenia = existente?.codigosBarras.map((c) => clave(c.codigo)) ?? [];
  const sumados = codigos.filter((c) => !tenia.includes(clave(c)));
  for (const codigo of sumados.filter((c) => !verificadorCorrecto(c))) {
    errores.push(
      `El código de barras ${codigo} no es válido: el último número no coincide con los demás. Si es un código interno, sumale una letra`,
    );
  }
  if (existente && tenia.length + sumados.length > MAX_CODIGOS) {
    errores.push(
      `Con los que ya tiene, pasa los ${MAX_CODIGOS} códigos de barras`,
    );
  }
  const categoria = elegirCategoria(d, datos, existente);
  if (
    categoria &&
    !permisos.includes('categorias.gestionar') &&
    !(categoria.id && (!categoria.padre || categoria.padre.id))
  ) {
    errores.push(
      `La categoría "${textoCategoria(categoria)}" no existe y no tenés permiso para crearla`,
    );
  }

  if (existente && unidadMedida && unidadMedida !== existente.unidadMedida) {
    if (datos.movidos.has(existente.id)) {
      errores.push(
        'El producto ya tiene movimientos de stock: la unidad de medida no se puede cambiar',
      );
    } else if (existente.presentaciones.length) {
      errores.push(
        'Las presentaciones del producto están en su unidad de medida: para cambiarla, quitalas antes desde su detalle',
      );
    } else if (
      datos.limites
        .get(existente.id)
        ?.some((limite) => errorDeCantidad(unidadMedida, limite))
    ) {
      errores.push(
        'El stock mínimo o máximo tiene decimales y con esa unidad tiene que ser entero: cambialo antes desde Inventario',
      );
    }
  }
  if (
    existente &&
    precioVenta !== undefined &&
    !Number.isNaN(precioVenta) &&
    !existente.precioVenta.eq(precioVenta) &&
    !permisos.includes('precios.editar')
  ) {
    errores.push('No tenés permiso para cambiar el precio de un producto');
  }

  // ── Stock inicial ──
  // En 0 queda sin movimientos, listo para cuando llegue.
  let stock = sucursal ? (d.stockInicial ?? 0) : 0;
  const errorStock =
    stock > 0 && unidadMedida && errorDeCantidad(unidadMedida, stock);
  if (errorStock) errores.push(`Stock inicial: ${errorStock}`);

  if (errores.length) return { ...base, accion: 'rechazar' };
  // Sin errores, los obligatorios están.
  const final: ProductoFinal = {
    sku: d.sku ?? undefined,
    nombre: nombre!,
    descripcion: d.descripcion ?? undefined,
    unidadMedida: unidadMedida!,
    precioVenta: precioVenta!,
    precioCosto: d.precioCosto ?? undefined,
    alicuotaIva: d.alicuotaIva ?? undefined,
    categoria,
    marca: d.marca ?? undefined,
    codigosBarras: sumados,
  };

  // ── Advertencias ──
  if (stock > 0 && sucursal && existente) {
    const motivo = datos.movidos.get(existente.id)?.includes(sucursal.id)
      ? `ya tiene movimientos en ${sucursal.nombre}. Para cambiarlo usá un ajuste`
      : !existente.activo
        ? 'el producto está inactivo'
        : existente.controlaVencimiento
          ? 'lleva control de vencimiento. Cargalo desde Inventario, en Cargar stock inicial, con sus lotes'
          : null;
    if (motivo) {
      advertencias.push(`No se carga el stock inicial: ${motivo}`);
      stock = 0;
    }
  }
  const costo = final.precioCosto ?? existente?.precioCosto ?? null;
  if (
    permisos.includes('costos.ver') &&
    quedaBajoCosto(final.precioVenta, costo) &&
    !(
      existente?.precioVenta.eq(final.precioVenta) &&
      existente.precioCosto?.eq(costo!)
    )
  ) {
    advertencias.push('El precio de venta queda por debajo del costo');
  }
  if (!existente) {
    const mismoNombre = vistos.nombres.get(clave(final.nombre));
    // Con un código distinto puede ser otro producto; sin ninguno, seguramente es el
    // mismo que se importa de nuevo.
    if (!final.sku && !codigos.length) {
      if (datos.nombres.has(clave(final.nombre))) {
        advertencias.push(
          'Ya hay un producto con este nombre: sin SKU ni código de barras se crea otro',
        );
      } else if (mismoNombre !== undefined) {
        advertencias.push(`Tiene el mismo nombre que la fila ${mismoNombre}`);
      }
    }
    if (mismoNombre === undefined) {
      vistos.nombres.set(clave(final.nombre), numero);
    }
    return { ...base, accion: 'crear', final, stock: stock || null };
  }

  const registro = compararCon(existente, final);
  const cambios = diferencias(registro.antes, registro.despues).map(
    ({ campo, antes, despues }) => ({
      campo: CAMPOS[campo] as string,
      antes: aMostrar(campo, antes),
      despues: aMostrar(campo, despues),
    }),
  );
  // Quien lo carga lo puede ver: sin permiso, la columna no se lee.
  const { precioCosto } = existente;
  if (
    final.precioCosto !== undefined &&
    !(precioCosto && precioCosto.eq(final.precioCosto))
  ) {
    cambios.push({
      campo: COLUMNAS.precioCosto.titulo,
      antes: aMostrar('precioVenta', precioCosto && Number(precioCosto)),
      despues: aMostrar('precioVenta', final.precioCosto),
    });
  }
  return {
    ...base,
    accion: cambios.length || stock ? 'actualizar' : 'igual',
    cambios,
    final,
    existente,
    registro,
    stock: stock || null,
  };
}

const compararCon = (e: Existente, final: ProductoFinal) => {
  const codigos = e.codigosBarras.map((c) => c.codigo);
  const antes = {
    nombre: e.nombre,
    descripcion: e.descripcion,
    sku: e.sku,
    codigoBarras: codigos,
    unidadMedida: e.unidadMedida,
    categoria: e.categoria && nombreCompletoCategoria(e.categoria),
    marca: e.marca?.nombre ?? null,
    precioVenta: Number(e.precioVenta),
    alicuotaIva: e.alicuotaIva && Number(e.alicuotaIva),
  } satisfies Valores;
  // La misma escrita distinto ("NIKE") no es un cambio.
  const mismaMarca =
    !final.marca || (e.marca && clave(e.marca.nombre) === clave(final.marca));
  return {
    antes,
    despues: {
      nombre: final.nombre,
      descripcion: final.descripcion ?? antes.descripcion,
      sku: final.sku ?? antes.sku,
      codigoBarras: [...codigos, ...final.codigosBarras],
      unidadMedida: final.unidadMedida,
      categoria: final.categoria
        ? textoCategoria(final.categoria)
        : antes.categoria,
      marca: mismaMarca ? antes.marca : final.marca,
      precioVenta: final.precioVenta,
      alicuotaIva: final.alicuotaIva ?? antes.alicuotaIva,
    } satisfies Valores,
  };
};

const importes = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2 });

function aMostrar(campo: string, valor: Valores[keyof Valores]) {
  if (valor === null || valor === undefined) return null;
  if (Array.isArray(valor)) return valor.join(', ');
  if (campo === 'unidadMedida') return ABREVIATURAS[valor as UnidadMedida];
  if (campo === 'precioVenta') return importes.format(Number(valor));
  return typeof valor === 'number'
    ? valor.toLocaleString('es-AR')
    : String(valor);
}

export const textoCategoria = ({ nombre, padre }: CategoriaElegida) =>
  nombreCompletoCategoria({ nombre, categoriaPadre: padre });

function elegirCategoria(
  { categoria, subcategoria }: FilaLeida['datos'],
  { categorias }: Datos,
  existente: Existente | undefined,
): CategoriaElegida | undefined {
  if (!categoria) return undefined;
  const actual = existente?.categoria;
  // Escribir solo la principal no lo saca de la subcategoría en la que ya está.
  if (
    actual?.categoriaPadre &&
    !subcategoria &&
    clave(actual.categoriaPadre.nombre) === clave(categoria)
  ) {
    return undefined;
  }
  const buscar = (nombre: string, padreId: string | null) =>
    categorias.find(
      (c) =>
        c.categoriaPadreId === padreId && clave(c.nombre) === clave(nombre),
    );
  const encontrada = buscar(categoria, null);
  const principal = {
    id: encontrada?.id ?? null,
    nombre: encontrada?.nombre ?? categoria,
  };
  if (!subcategoria) return { ...principal, padre: null };
  const hija = encontrada && buscar(subcategoria, encontrada.id);
  return {
    id: hija?.id ?? null,
    nombre: hija?.nombre ?? subcategoria,
    padre: principal,
  };
}
