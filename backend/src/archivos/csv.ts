import { desfase } from '../planes/inicio-de-mes.js';
import type { Columna, Valor } from './excel.js';

export const TIPO_CSV = 'text/csv; charset=utf-8';

// Excel lo reconoce como UTF-8 solo si empieza con esto.
const BOM = '\uFEFF';

// Un .csv como los que abre y guarda Excel en español: punto y coma, y coma decimal. Lo
// lee también leerPlanilla(). Las fechas van con la hora de la empresa, como en crearExcel().
export function crearCsv<F>(
  zonaHoraria: string,
  columnas: Columna<F>[],
  filas: F[],
) {
  const texto = (valor: Valor) =>
    celda(valor instanceof Date ? conHora(valor, zonaHoraria) : valor);
  const lineas = [
    columnas.map(({ titulo }) => texto(titulo)),
    ...filas.map((fila) => columnas.map(({ valor }) => texto(valor(fila)))),
  ];
  return Buffer.from(
    BOM + lineas.map((linea) => `${linea.join(';')}\r\n`).join(''),
  );
}

// "31/12/2026 18:30"
function conHora(fecha: Date, zonaHoraria: string) {
  const [dia, hora] = new Date(fecha.getTime() + desfase(zonaHoraria, fecha))
    .toISOString()
    .split('T');
  return `${dia.split('-').reverse().join('/')} ${hora.slice(0, 5)}`;
}

function celda(valor: string | number | null) {
  if (valor === null) return '';
  if (typeof valor === 'number') return String(valor).replace('.', ',');
  // Excel ejecutaría como fórmula un texto que empieza así. Con una tabulación adelante
  // queda como texto, y al importarlo se descarta.
  const texto = /^[=+\-@]/.test(valor) ? `\t${valor}` : valor;
  return /[;"\r\n\t]/.test(texto) ? `"${texto.replaceAll('"', '""')}"` : texto;
}
