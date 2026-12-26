import type { Columna } from './excel.js';

export const TIPO_CSV = 'text/csv; charset=utf-8';

// Excel lo reconoce como UTF-8 solo si empieza con esto.
const BOM = '\uFEFF';

// Un .csv como los que abre y guarda Excel en español: punto y coma, y coma decimal. Lo
// lee también leerPlanilla().
export function crearCsv<F>(
  columnas: Columna<F, string | number | null>[],
  filas: F[],
) {
  const lineas = [
    columnas.map(({ titulo }) => celda(titulo)),
    ...filas.map((fila) => columnas.map(({ valor }) => celda(valor(fila)))),
  ];
  return Buffer.from(
    BOM + lineas.map((linea) => `${linea.join(';')}\r\n`).join(''),
  );
}

function celda(valor: string | number | null) {
  if (valor === null) return '';
  if (typeof valor === 'number') return String(valor).replace('.', ',');
  // Excel ejecutaría como fórmula un texto que empieza así. Con una tabulación adelante
  // queda como texto, y al importarlo se descarta.
  const texto = /^[=+\-@]/.test(valor) ? `\t${valor}` : valor;
  return /[;"\r\n\t]/.test(texto) ? `"${texto.replaceAll('"', '""')}"` : texto;
}
