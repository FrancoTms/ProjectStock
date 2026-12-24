import { BadRequestException } from '@nestjs/common';
import type { VariantesDto } from './dto/variantes.dto.js';

const LARGO_SKU = 50;
// De cada valor, lo que entra en el SKU generado: "Rojo oscuro" → ROJOOSCU.
const LARGO_VALOR = 8;

const sinTildes = (texto: string) =>
  texto.normalize('NFD').replace(/\p{M}/gu, '');

// Compara como la base, que no distingue mayúsculas ni tildes.
export const clave = (texto: string) => sinTildes(texto).toLowerCase();

const hayRepetidos = (textos: string[]) =>
  new Set(textos.map(clave)).size < textos.length;

// El texto que la identifica: "M / Rojo".
export const nombreVariante = (valores: string[]) => valores.join(' / ');

// "Remera (M / Rojo)"; un producto simple, solo con su nombre.
export const conVariante = (p: { nombre: string; variante: string | null }) =>
  p.variante ? `${p.nombre} (${p.variante})` : p.nombre;

// Lo que no se puede controlar campo por campo.
export function exigirVariantesValidas({
  atributos,
  combinaciones,
}: VariantesDto) {
  if (hayRepetidos(atributos)) {
    throw new BadRequestException('Hay dos atributos con el mismo nombre');
  }
  if (combinaciones.some((c) => c.valores.length !== atributos.length)) {
    throw new BadRequestException(
      'Cada variante necesita un valor en cada atributo',
    );
  }
  if (hayRepetidos(combinaciones.map((c) => nombreVariante(c.valores)))) {
    throw new BadRequestException('Hay dos variantes iguales');
  }
}

// El del producto más los valores: P-00001-M-ROJO. Si ya está en uso, sigue con
// un número: P-00001-M-ROJO-2. `usados` lleva claves, y se le suma el generado.
export function generarSkuVariante(
  skuProducto: string,
  valores: string[],
  usados: Set<string>,
) {
  const partes = valores
    .map((valor) =>
      sinTildes(valor)
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
        .slice(0, LARGO_VALOR),
    )
    .filter(Boolean);
  for (let numero = 1; ; numero++) {
    const final = ['', ...partes, ...(numero > 1 ? [numero] : [])].join('-');
    const sku = skuProducto.slice(0, LARGO_SKU - final.length) + final;
    if (usados.has(clave(sku))) continue;
    usados.add(clave(sku));
    return sku;
  }
}
