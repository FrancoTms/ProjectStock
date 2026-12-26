import { BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { type Celda, leerPlanilla } from '../../archivos/planillas.js';
import type { UnidadMedida } from '../../generated/prisma/client.js';
import { ALICUOTAS_IVA } from '../dto/crear-producto.dto.js';
import { clave } from '../variantes.js';
import {
  type Columna,
  columnaDe,
  COLUMNAS,
  esPropia,
  LISTA_COLUMNAS,
} from './columnas.js';
import { FilaDto } from './dto/fila.dto.js';

export const MAXIMO_FILAS = 5000;

export type FilaLeida = {
  // La que se ve en Excel.
  numero: number;
  // Como vinieron, para devolverlas en el archivo de rechazadas.
  celdas: Celda[];
  datos: Partial<FilaDto>;
  // Las que no se pudieron leer: no están en datos, pero tampoco vacías.
  ilegibles: Columna[];
  errores: string[];
};

export type ArchivoLeido = {
  // Una por cada celda. Sin columna = no la reconocemos.
  titulos: { titulo: string; columna?: Columna }[];
  filas: FilaLeida[];
};

const vacia = (celda: Celda | undefined) =>
  celda === null || celda === undefined || String(celda).trim() === '';

// Lee el archivo y controla cada fila por separado, sin mirar la base.
// ignoradas: no se leen, así que tampoco pueden tener errores.
export async function leerArchivo(
  archivo: Buffer,
  ignoradas: Columna[],
): Promise<ArchivoLeido> {
  const filas = await leerPlanilla(archivo);
  const primera = filas.findIndex((fila) => !fila.every(vacia));
  if (primera === -1) throw new BadRequestException('El archivo está vacío');

  const titulos = leerTitulos(filas[primera]);
  const conDatos = filas
    .map((celdas, i) => ({ celdas, numero: i + 1 }))
    .slice(primera + 1)
    .filter(({ celdas }) => titulos.some((_, i) => !vacia(celdas[i])));
  if (!conDatos.length) {
    throw new BadRequestException(
      'El archivo no tiene productos: completá al menos una fila debajo de los títulos',
    );
  }
  if (conDatos.length > MAXIMO_FILAS) {
    throw new BadRequestException(
      `El archivo tiene ${conDatos.length.toLocaleString('es-AR')} productos y el máximo es ${MAXIMO_FILAS.toLocaleString('es-AR')}: dividilo en varios`,
    );
  }
  return {
    titulos,
    filas: conDatos.map(({ celdas, numero }) => ({
      numero,
      celdas,
      ...leerFila(titulos, celdas, ignoradas),
    })),
  };
}

function leerTitulos(celdas: Celda[]) {
  const titulos = celdas.map((celda) => ({
    titulo: vacia(celda) ? '' : String(celda).trim(),
    columna: columnaDe(celda),
  }));
  const repetida = LISTA_COLUMNAS.find(
    (columna) => titulos.filter((t) => t.columna === columna).length > 1,
  );
  if (repetida) {
    throw new BadRequestException(
      `La columna "${COLUMNAS[repetida].titulo}" está más de una vez: dejá una sola`,
    );
  }
  const hay = (columna: Columna) => titulos.some((t) => t.columna === columna);
  if (!hay('nombre') && !hay('sku') && !hay('codigosBarras')) {
    throw new BadRequestException(
      'No encontramos los títulos de las columnas en la primera fila. Usá la plantilla para que coincidan',
    );
  }
  return titulos;
}

export const desconocidas = ({ titulos }: ArchivoLeido) =>
  titulos
    .filter((t) => t.titulo && !t.columna && !esPropia(t.titulo))
    .map((t) => t.titulo);

// Si alguna fila tiene algo en esa columna. Un 0 en el stock es lo mismo que nada.
export function traeDatos({ titulos, filas }: ArchivoLeido, columna: Columna) {
  const i = titulos.findIndex((t) => t.columna === columna);
  return (
    i !== -1 &&
    filas.some(({ celdas }) => !vacia(celdas[i]) && aTexto(celdas[i]) !== '0')
  );
}

function leerFila(
  titulos: ArchivoLeido['titulos'],
  celdas: Celda[],
  ignoradas: Columna[],
) {
  const errores: string[] = [];
  const ilegibles: Columna[] = [];
  const crudos: Partial<Record<Columna, unknown>> = {};
  for (const [i, { columna }] of titulos.entries()) {
    if (!columna || ignoradas.includes(columna) || vacia(celdas[i])) continue;
    const { valor, error } = LECTORES[columna](celdas[i]!);
    if (error) {
      errores.push(error);
      ilegibles.push(columna);
    } else {
      crudos[columna] = valor;
    }
  }
  // La plantilla lleva la subcategoría aparte, pero la app muestra "Ropa › Remeras".
  if (typeof crudos.categoria === 'string' && !crudos.subcategoria) {
    const partes = crudos.categoria.split(/[›>]/).map((p) => p.trim());
    if (partes.length === 2 && partes.every(Boolean)) {
      [crudos.categoria, crudos.subcategoria] = partes;
    }
  }
  if (crudos.subcategoria && !crudos.categoria) {
    errores.push('Indicá también la categoría de la subcategoría');
  }
  const datos = plainToInstance(FilaDto, crudos);
  // Lo que falta se controla después: en un producto que ya existe no es obligatorio.
  const invalidos = validateSync(datos, { skipMissingProperties: true });
  return {
    datos,
    ilegibles,
    errores: [
      ...errores,
      ...invalidos.map((e) => Object.values(e.constraints ?? {})[0]),
    ],
  };
}

type Lectura = { valor?: unknown; error?: string };

const texto = (celda: Celda): Lectura => ({ valor: aTexto(celda) });

export const aTexto = (celda: Celda) =>
  celda instanceof Date
    ? celda.toLocaleDateString('es-AR', { timeZone: 'UTC' })
    : String(celda ?? '').trim();

// Excel guarda hasta 15 cifras, y un código más largo pierde las últimas. En un .csv
// quedan además como 7,79E+12.
const codigo =
  (que: string) =>
  (celda: Celda): Lectura => {
    const valor = aTexto(celda);
    const perdioCifras =
      (typeof celda === 'number' && Math.abs(celda) >= 1e15) ||
      /^\d+([.,]\d+)?E\+\d+$/i.test(valor);
    return perdioCifras
      ? {
          error: `Excel recortó el ${que} "${valor}": poné la columna con formato de texto y escribilo de nuevo`,
        }
      : { valor };
  };

function codigos(celda: Celda): Lectura {
  const { valor, error } = codigo('código de barras')(celda);
  if (error) return { error };
  const lista = (valor as string).split(/[\s,;|]+/).filter(Boolean);
  // El mismo dos veces en la celda es uno solo.
  return { valor: [...new Map(lista.map((c) => [clave(c), c])).values()] };
}

// Escrito a mano, a la argentina ("1.234,50") o con punto decimal ("1234.50"), igual que
// en los formularios (frontend/src/lib/importes.ts y leerCantidad()). Un punto seguido de
// tres cifras separa miles. NaN = no es un número.
function leerNumero(escrito: string, decimales: number) {
  const limpio = escrito.replace(/[\s$%]/g, '');
  const conComa = new RegExp(
    `^-?(\\d+|[1-9]\\d{0,2}(\\.\\d{3})+)(,\\d{1,${decimales}})?$`,
  );
  if (conComa.test(limpio)) {
    return Number(limpio.replaceAll('.', '').replace(',', '.'));
  }
  const conPunto =
    decimales > 2 ? /^-?(\d+\.\d{1,2}|0\.\d{3})$/ : /^-?\d+\.\d{1,2}$/;
  return conPunto.test(limpio) ? Number(limpio) : NaN;
}

// Una fórmula puede dar 10,333333: en Excel se ve redondeado, y así se importa.
const numero =
  (decimales: number) =>
  (celda: Celda): Lectura => ({
    valor:
      typeof celda === 'number'
        ? Number(celda.toFixed(decimales))
        : typeof celda === 'string'
          ? leerNumero(celda, decimales)
          : NaN,
  });

// Las cantidades no se redondean: solo se saca el error que arrastran las cuentas.
const cantidad = (celda: Celda): Lectura =>
  typeof celda === 'number'
    ? { valor: Number(celda.toFixed(6)) }
    : numero(3)(celda);

function alicuota(celda: Celda): Lectura {
  const { valor } = numero(4)(celda) as { valor: number };
  // Con formato de porcentaje, Excel guarda 21 % como 0,21.
  const enPorcentaje =
    typeof celda === 'number' && valor > 0 && valor < 1
      ? Number((valor * 100).toFixed(2))
      : valor;
  return ALICUOTAS_IVA.includes(enPorcentaje)
    ? { valor: enPorcentaje }
    : {
        error: `El IVA "${aTexto(celda)}" no es válido: usá 0, 2,5, 5, 10,5, 21 o 27`,
      };
}

// El primero es el de la plantilla.
const NOMBRES_UNIDAD: Record<UnidadMedida, string[]> = {
  UNIDAD: ['unidad', 'unidades', 'un', 'uni', 'u'],
  KG: ['kg', 'kgs', 'kilo', 'kilos', 'kilogramo', 'kilogramos', 'kilogramokg'],
  G: ['g', 'gr', 'grs', 'gramo', 'gramos', 'gramog'],
  LITRO: ['litro', 'litros', 'l', 'lt', 'lts', 'litrol'],
  ML: ['ml', 'mililitro', 'mililitros', 'mililitroml'],
  METRO: ['metro', 'metros', 'm', 'mt', 'mts', 'metrom'],
};

// Como se escribe en la plantilla.
export const nombreDeUnidad = (unidad: UnidadMedida) =>
  NOMBRES_UNIDAD[unidad][0];

const POR_NOMBRE = new Map(
  (Object.keys(NOMBRES_UNIDAD) as UnidadMedida[]).flatMap((unidad) =>
    NOMBRES_UNIDAD[unidad].map((nombre) => [nombre, unidad] as const),
  ),
);

function unidad(celda: Celda): Lectura {
  const escrita = aTexto(celda);
  const valor = POR_NOMBRE.get(clave(escrita).replace(/[^a-z]/g, ''));
  return valor
    ? { valor }
    : {
        error: `La unidad de medida "${escrita}" no existe: usá unidad, kg, g, litro, ml o metro`,
      };
}

const LECTORES: Record<Columna, (celda: Celda) => Lectura> = {
  nombre: texto,
  unidadMedida: unidad,
  precioVenta: numero(2),
  sku: codigo('SKU'),
  codigosBarras: codigos,
  descripcion: texto,
  categoria: texto,
  subcategoria: texto,
  marca: texto,
  precioCosto: numero(2),
  alicuotaIva: alicuota,
  stockInicial: cantidad,
};
