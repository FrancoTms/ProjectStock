import { Prisma } from '../generated/prisma/client.js';

// Para ordenar por ubicación (HU-02-43) como se recorre el depósito: "Góndola 2" va antes
// que "Góndola 10". Completa cada número con ceros hasta 9 cifras.
export const claveDeUbicacion = (columna: Prisma.Sql) =>
  Prisma.sql`REGEXP_REPLACE(
    REGEXP_REPLACE(${columna}, '([0-9]+)', '00000000$1'),
    '[0-9]*([0-9]{9})', '$1')`;
