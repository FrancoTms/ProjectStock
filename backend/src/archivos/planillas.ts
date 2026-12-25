import { BadRequestException } from '@nestjs/common';
import { unzipSync } from 'fflate';
import { readSheet } from 'read-excel-file/universal-single-thread';

export type Celda = string | number | boolean | Date | null;

// Un .xlsx liviano puede descomprimirse en uno enorme.
const DESCOMPRIMIDO_MAXIMO = 60 * 1024 * 1024;

const FIRMA_ZIP = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
// El formato de Excel hasta 2003.
const FIRMA_XLS = Buffer.from([0xd0, 0xcf, 0x11, 0xe0]);

const empiezaCon = (archivo: Buffer, firma: Buffer) =>
  archivo.subarray(0, firma.length).equals(firma);

// Las filas de la primera hoja de un .xlsx, o las de un .csv. Van todas, también las
// vacías: la posición es el número de fila que se ve en Excel, menos uno. Se reconoce por
// el contenido, no por el nombre del archivo.
export async function leerPlanilla(archivo: Buffer): Promise<Celda[][]> {
  if (empiezaCon(archivo, FIRMA_ZIP)) return leerXlsx(archivo);
  if (empiezaCon(archivo, FIRMA_XLS)) {
    throw new BadRequestException(
      'El archivo es de una versión vieja de Excel (.xls): abrilo y guardalo como .xlsx',
    );
  }
  return leerCsv(aTexto(archivo));
}

async function leerXlsx(archivo: Buffer) {
  try {
    exigirTamanoRazonable(archivo);
    // Los tipos de la biblioteca ponen el constructor de Date en lugar de la fecha.
    return (await readSheet(archivo)) as unknown as Celda[][];
  } catch (error) {
    if (error instanceof BadRequestException) throw error;
    throw new BadRequestException(
      'No pudimos leer el archivo: puede estar dañado o tener contraseña. Abrilo en Excel y guardalo de nuevo como .xlsx',
    );
  }
}

// Mira lo que cada parte dice que ocupa, sin descomprimirla. Al leerla después no puede
// ocupar más que eso.
function exigirTamanoRazonable(archivo: Buffer) {
  let total = 0;
  unzipSync(archivo, {
    filter: ({ originalSize }) => {
      total += originalSize;
      return false;
    },
  });
  if (total > DESCOMPRIMIDO_MAXIMO) {
    throw new BadRequestException(
      'El archivo tiene demasiado contenido: dejá solo la hoja con los productos',
    );
  }
}

// Excel en español guarda los .csv en Windows-1252, salvo que se elija UTF-8.
function aTexto(archivo: Buffer) {
  if (archivo[0] === 0xff && archivo[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(archivo);
  }
  if (archivo.includes(0)) {
    throw new BadRequestException('El archivo tiene que ser .xlsx o .csv');
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(archivo);
  } catch {
    return new TextDecoder('windows-1252').decode(archivo);
  }
}

// El separador depende de la computadora: con coma decimal, Excel usa punto y coma.
const SEPARADORES = [';', ',', '\t'];

function separadorDe(texto: string) {
  // Lo que está entre comillas no cuenta.
  const titulos = texto
    .replace(/"[^"]*"/g, '')
    .split(/[\r\n]+/)
    .find((linea) => linea.trim());
  const veces = (separador: string) =>
    (titulos ?? '').split(separador).length - 1;
  return SEPARADORES.reduce((mejor, otro) =>
    veces(otro) > veces(mejor) ? otro : mejor,
  );
}

function leerCsv(texto: string): Celda[][] {
  const separador = separadorDe(texto);
  const filas: Celda[][] = [];
  let fila: Celda[] = [];
  let valor = '';
  let entreComillas = false;
  const cerrarCelda = () => {
    fila.push(valor.trim() || null);
    valor = '';
  };
  const cerrarFila = () => {
    cerrarCelda();
    filas.push(fila);
    fila = [];
  };
  for (let i = 0; i < texto.length; i++) {
    const letra = texto[i];
    if (entreComillas) {
      if (letra !== '"') valor += letra;
      // Dos seguidas son una comilla del texto.
      else if (texto[i + 1] === '"') valor += texto[++i];
      else entreComillas = false;
    } else if (letra === '"' && !valor.trim()) {
      valor = '';
      entreComillas = true;
    } else if (letra === separador) {
      cerrarCelda();
    } else if (letra === '\n' || letra === '\r') {
      if (letra === '\r' && texto[i + 1] === '\n') i++;
      cerrarFila();
    } else {
      valor += letra;
    }
  }
  if (valor || fila.length) cerrarFila();
  return filas;
}
