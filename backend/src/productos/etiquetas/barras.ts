import bwipjs from 'bwip-js/node';
import { simbologiaDe } from '../codigos-barras.js';
import type { Formato } from './formatos.js';

// Lo que tiene que quedar en blanco a cada lado para que el lector lo encuentre, en
// módulos (el ancho de la barra más fina).
const BLANCO = 11;

// En milímetros. Con barras más finas, muchos lectores no lo leen.
const MODULO_MINIMO = 0.19;
// El tamaño normal de un código de fábrica es 0,33.
const MODULO_MAXIMO = 0.5;
// Un punto de las impresoras térmicas comunes (203 por pulgada).
const PUNTO = 25.4 / 203;

// Code 128 lleva solo los caracteres comunes: sin eñes, tildes ni símbolos raros.
export const sePuedeImprimir = (codigo: string) => /^[!-~]+$/.test(codigo);

// Los anchos de las barras y de los espacios, en módulos. Empieza con una barra.
export function barrasDe(codigo: string) {
  const [{ sbs }] = bwipjs.raw({
    bcid: simbologiaDe(codigo),
    text: codigo,
  }) as {
    sbs: number[];
  }[];
  return { anchos: sbs, total: sbs.reduce((suma, ancho) => suma + ancho, 0) };
}

// Cuánto mide cada módulo en esa etiqueta, en milímetros. null = no entra de forma que
// se pueda leer.
export function moduloPara(total: number, { ancho, margen, hoja }: Formato) {
  // El margen de la etiqueta también queda en blanco.
  const entra = Math.min(
    (ancho - 2 * margen) / total,
    ancho / (total + 2 * BLANCO),
    MODULO_MAXIMO,
  );
  if (entra < MODULO_MINIMO) return null;
  // En un rollo, las barras de puntos enteros salen parejas.
  const puntos = Math.floor(entra / PUNTO + 1e-9);
  return !hoja && puntos >= 2 ? puntos * PUNTO : entra;
}
