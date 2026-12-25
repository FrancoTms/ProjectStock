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

// Con 8, 12 o 13 números es un código de fábrica y se controla (HU-02-19); cualquier
// otro es interno y vale como está. La misma cuenta está en
// frontend/src/lib/codigos-barras.ts.
export const verificadorCorrecto = (codigo: string) =>
  !/^(\d{8}|\d{12,13})$/.test(codigo) ||
  verifica(codigo) ||
  (/^[01]\d{7}$/.test(codigo) && verifica(expandirUpcE(codigo)));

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
