import writeExcelFile from 'write-excel-file/node';
import { desfase } from '../planes/inicio-de-mes.js';

export const TIPO_EXCEL =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export type Valor = string | number | Date | null;

export type Columna<F, V extends Valor = Valor> = {
  titulo: string;
  // En caracteres.
  ancho: number;
  valor: (fila: F) => V;
  // La celda queda con formato de texto, también vacía: si se completa a mano, Excel no
  // le saca los ceros de adelante ni convierte un código largo en 7,79E+12.
  comoTexto?: boolean;
};

type Hoja = ReturnType<typeof crearHoja>;

// Una hoja con los títulos fijos arriba. Los números y las fechas van como tales, para
// poder sumarlos y ordenarlos; un texto que empieza con "=" queda como texto. Excel no
// guarda la zona horaria: las fechas se escriben con la hora de la empresa.
export function crearHoja<F>(
  nombre: string,
  zonaHoraria: string,
  columnas: Columna<F>[],
  filas: F[],
) {
  const celda = (valor: Valor, comoTexto?: boolean) => {
    if (comoTexto) {
      return {
        value: valor === null ? undefined : String(valor),
        type: String,
        format: '@',
      };
    }
    if (valor === null) return null;
    if (typeof valor === 'number') return { value: valor, type: Number };
    if (typeof valor === 'string') return { value: valor, type: String };
    return {
      value: new Date(valor.getTime() + desfase(zonaHoraria, valor)),
      type: Date,
      format: 'dd/mm/yyyy hh:mm',
    };
  };
  return {
    sheet: nombre,
    data: [
      columnas.map(({ titulo }) => ({
        value: titulo,
        type: String,
        fontWeight: 'bold' as const,
      })),
      ...filas.map((fila) =>
        columnas.map(({ valor, comoTexto }) => celda(valor(fila), comoTexto)),
      ),
    ],
    columns: columnas.map(({ ancho }) => ({ width: ancho })),
    stickyRowsCount: 1,
  };
}

// El .xlsx con esas hojas.
export const crearLibro = (hojas: Hoja[]) => writeExcelFile(hojas).toBuffer();

// Con una sola hoja.
export const crearExcel = <F>(
  hoja: string,
  zonaHoraria: string,
  columnas: Columna<F>[],
  filas: F[],
) => crearLibro([crearHoja(hoja, zonaHoraria, columnas, filas)]);
