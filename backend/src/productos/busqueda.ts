import { Prisma } from '../generated/prisma/client.js';

export const POR_PAGINA = 20;

// Cada palabra tiene que estar en el nombre, la variante, el SKU o un código de
// barras del mismo producto o variante: "remera rojo" encuentra la remera roja.
// alias: el de la tabla productos en la consulta.
export function coincide(buscar: string, alias: 'b' | 'p' | 'v') {
  const tabla = Prisma.raw(alias);
  return Prisma.join(
    buscar.split(/\s+/).map((palabra) => {
      const patron = `%${palabra.replace(/[!%_]/g, '!$&')}%`;
      return Prisma.sql`(
        ${tabla}.nombre LIKE ${patron} ESCAPE '!'
        OR ${tabla}.variante LIKE ${patron} ESCAPE '!'
        OR ${tabla}.sku LIKE ${patron} ESCAPE '!'
        OR EXISTS (
          SELECT 1 FROM codigos_barras c
          WHERE c.producto_id = ${tabla}.id AND c.codigo LIKE ${patron} ESCAPE '!'
        ))`;
    }),
    ' AND ',
  );
}

// Una principal incluye los productos de sus subcategorías. p es el producto o, en
// las variantes, el que las agrupa: es el que tiene la categoría.
export const enCategoria = (negocioId: string, categoria: string) =>
  Prisma.sql`p.categoria_id IN (
    SELECT c.id FROM categorias c
    WHERE c.negocio_id = ${negocioId}
      AND (c.id = ${categoria} OR c.categoria_padre_id = ${categoria}))`;
