import writeExcelFile from 'write-excel-file/node';
import { desfase } from '../planes/inicio-de-mes.js';

export const TIPO_EXCEL =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

type Valor = string | number | Date | null;

type Columna<F> = {
  titulo: string;
  // En caracteres.
  ancho: number;
  valor: (fila: F) => Valor;
};

// Un .xlsx con los títulos fijos arriba. Los números y las fechas van como tales, para
// poder sumarlos y ordenarlos; un texto que empieza con "=" queda como texto. Excel no
// guarda la zona horaria: las fechas se escriben con la hora de la empresa.
export function crearExcel<F>(
  hoja: string,
  zonaHoraria: string,
  columnas: Columna<F>[],
  filas: F[],
) {
  const celda = (valor: Valor) => {
    if (valor === null) return null;
    if (typeof valor === 'number') return { value: valor, type: Number };
    if (typeof valor === 'string') return { value: valor, type: String };
    return {
      value: new Date(valor.getTime() + desfase(zonaHoraria, valor)),
      type: Date,
      format: 'dd/mm/yyyy hh:mm',
    };
  };
  return writeExcelFile(
    [
      columnas.map(({ titulo }) => ({
        value: titulo,
        type: String,
        fontWeight: 'bold' as const,
      })),
      ...filas.map((fila) => columnas.map(({ valor }) => celda(valor(fila)))),
    ],
    {
      sheet: hoja,
      columns: columnas.map(({ ancho }) => ({ width: ancho })),
      stickyRowsCount: 1,
    },
  ).toBuffer();
}
