import { crearHoja, crearLibro } from '../../archivos/excel.js';
import type { CodigoPermiso } from '../../permisos/catalogo.js';
import {
  type Columna,
  COLUMNAS,
  COMO_TEXTO,
  esPropia,
  FILA_ORIGINAL,
  LISTA_COLUMNAS,
  MOTIVO,
} from './columnas.js';
import type { FilaEvaluada } from './evaluar.js';
import { type ArchivoLeido, aTexto, MAXIMO_FILAS } from './leer-archivo.js';

// Las celdas ya van como texto o como número: no hay fechas que pasar a la hora de la
// empresa.
const ZONA = 'UTC';

// Las que no puede cargar.
export const columnasSinPermiso = (permisos: CodigoPermiso[]): Columna[] => [
  ...(permisos.includes('costos.ver') ? [] : (['precioCosto'] as const)),
  ...(permisos.includes('stock.ajustar') ? [] : (['stockInicial'] as const)),
];

// La plantilla para completar, con una segunda hoja que explica cada columna.
export function crearPlantilla(permisos: CodigoPermiso[]) {
  const sinPermiso = columnasSinPermiso(permisos);
  const columnas = LISTA_COLUMNAS.filter((c) => !sinPermiso.includes(c));
  return crearLibro([
    crearHoja(
      'Productos',
      ZONA,
      columnas.map((columna) => ({
        titulo: COLUMNAS[columna].titulo,
        ancho: COLUMNAS[columna].ancho,
        comoTexto: COMO_TEXTO.includes(columna),
        valor: () => null,
      })),
      Array.from({ length: MAXIMO_FILAS }),
    ),
    crearHoja(
      'Ayuda',
      ZONA,
      [
        { titulo: 'Columna', ancho: 20, valor: (c) => COLUMNAS[c].titulo },
        {
          titulo: 'Obligatoria',
          ancho: 12,
          valor: (c) => (COLUMNAS[c].obligatoria ? 'Sí' : 'No'),
        },
        { titulo: 'Qué va', ancho: 100, valor: (c) => COLUMNAS[c].ayuda },
        { titulo: 'Ejemplo', ancho: 22, valor: (c) => COLUMNAS[c].ejemplo },
      ],
      columnas,
    ),
  ]);
}

// Las filas rechazadas como vinieron, con el motivo: se corrigen y se vuelve a subir ese
// mismo archivo.
export function crearRechazadas(
  { titulos, filas }: ArchivoLeido,
  evaluadas: FilaEvaluada[],
) {
  const rechazadas = filas.flatMap((fila, i) =>
    evaluadas[i].accion === 'rechazar'
      ? { ...fila, motivo: evaluadas[i].errores.join('. ') }
      : [],
  );
  if (!rechazadas.length) return null;
  const propias = titulos
    .map((t, i) => ({ ...t, i }))
    .filter((t) => t.titulo && !esPropia(t.titulo));
  return crearLibro([
    crearHoja(
      'Rechazadas',
      ZONA,
      [
        { titulo: MOTIVO, ancho: 60, valor: (fila) => fila.motivo },
        { titulo: FILA_ORIGINAL, ancho: 12, valor: (fila) => fila.numero },
        ...propias.map(({ titulo, columna, i }) => ({
          titulo,
          ancho: columna ? COLUMNAS[columna].ancho : 16,
          comoTexto: !!columna && COMO_TEXTO.includes(columna),
          valor: ({ celdas }: (typeof rechazadas)[number]) => {
            const celda = celdas[i] ?? null;
            return celda === null || typeof celda === 'number'
              ? celda
              : aTexto(celda);
          },
        })),
      ],
      rechazadas,
    ),
  ]);
}
