import { BadRequestException } from '@nestjs/common';
import type { Identificador } from './identificadores.js';

// EAN-8, UPC (12) y EAN-13: el último número verifica a los demás, que valen 3 y 1
// alternados desde la derecha.
const verifica = (codigo: string) => {
  const numeros = [...codigo].reverse().map(Number);
  const suma = numeros.reduce((total, n, i) => total + n * (i % 2 ? 3 : 1), 0);
  return suma % 10 === 0;
};

// Un UPC-E es un UPC de 12 al que se le sacaron ceros: verifica el largo.
const expandirUpcE = (codigo: string) => {
  const [sistema, a, b, c, d, e, ultimo, verificador] = codigo;
  const medio =
    ultimo <= '2'
      ? `${a}${b}${ultimo}0000${c}${d}${e}`
      : ultimo === '3'
        ? `${a}${b}${c}00000${d}${e}`
        : ultimo === '4'
          ? `${a}${b}${c}${d}00000${e}`
          : `${a}${b}${c}${d}${e}0000${ultimo}`;
  return `${sistema}${medio}${verificador}`;
};

const esUpcE = (codigo: string) =>
  /^[01]\d{7}$/.test(codigo) && verifica(expandirUpcE(codigo));

// Con 8, 12 o 13 números es un código de fábrica y se controla (HU-02-19); cualquier
// otro es interno y vale como está. La misma cuenta está en
// frontend/src/lib/codigos-barras.ts.
export const verificadorCorrecto = (codigo: string) =>
  !/^(\d{8}|\d{12,13})$/.test(codigo) || verifica(codigo) || esUpcE(codigo);

// Cómo se imprime en barras (HU-02-22). Los internos, y los de fábrica que se cargaron
// con el verificador mal antes de que se controlara, van en Code 128.
export function simbologiaDe(codigo: string) {
  if (/^\d+$/.test(codigo) && verifica(codigo)) {
    if (codigo.length === 13) return 'ean13';
    if (codigo.length === 12) return 'upca';
    if (codigo.length === 8) return 'ean8';
  }
  return esUpcE(codigo) ? 'upce' : 'code128';
}

// Con el verificador: "290012345678" → "2900123456785".
export const conVerificador = (numeros: string) => {
  const suma = [...numeros]
    .reverse()
    .reduce((total, n, i) => total + Number(n) * (i % 2 ? 1 : 3), 0);
  return `${numeros}${(10 - (suma % 10)) % 10}`;
};

export function exigirVerificadores(codigos: Identificador[]) {
  const malo = codigos.find(({ valor }) => !verificadorCorrecto(valor));
  if (!malo) return;
  throw new BadRequestException({
    statusCode: 400,
    error: 'Bad Request',
    codigo: 'CODIGO_BARRAS_INVALIDO',
    message: `El código de barras ${malo.valor} no es válido: el último número no coincide con los demás. Si es un código interno, sumale una letra`,
    combinacion: malo.combinacion,
  });
}
