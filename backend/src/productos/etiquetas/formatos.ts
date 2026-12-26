// Los tamaños de etiqueta (HU-02-22), en milímetros. Los nombres que se eligen están en
// frontend/src/lib/etiquetas.ts: si cambia uno, cambiá el otro.
export type Formato = {
  ancho: number;
  alto: number;
  // Lo que queda libre en cada borde de la etiqueta.
  margen: number;
  // En puntos tipográficos.
  letraNombre: number;
  letraPrecio: number;
  letraCodigo: number;
  // Además del renglón de la variante.
  lineasNombre: number;
  // Cómo se reparten en la hoja A4. Sin esto es un rollo: cada etiqueta va en una página
  // de su tamaño.
  hoja?: {
    columnas: number;
    filas: number;
    izquierda: number;
    arriba: number;
    // De una columna a la siguiente: el ancho más la separación.
    paso: number;
  };
};

export const A4 = { ancho: 210, alto: 297 };

export const FORMATOS = {
  // Las planchas autoadhesivas más comunes: 65, 24 y 14 por hoja.
  A4_38X21: {
    ancho: 38.1,
    alto: 21.2,
    margen: 1.5,
    letraNombre: 6,
    letraPrecio: 10,
    letraCodigo: 5.5,
    lineasNombre: 1,
    hoja: { columnas: 5, filas: 13, izquierda: 4.75, arriba: 10.7, paso: 40.6 },
  },
  A4_70X37: {
    ancho: 70,
    alto: 37,
    // Llega al borde de la hoja, donde muchas impresoras no imprimen.
    margen: 5,
    letraNombre: 9,
    letraPrecio: 16,
    letraCodigo: 7,
    lineasNombre: 1,
    hoja: { columnas: 3, filas: 8, izquierda: 0, arriba: 0.5, paso: 70 },
  },
  A4_99X38: {
    ancho: 99.1,
    alto: 38.1,
    margen: 3,
    letraNombre: 11,
    letraPrecio: 20,
    letraCodigo: 8,
    lineasNombre: 1,
    hoja: {
      columnas: 2,
      filas: 7,
      izquierda: 4.65,
      arriba: 15.15,
      paso: 101.6,
    },
  },
  ROLLO_40X25: {
    ancho: 40,
    alto: 25,
    margen: 1.5,
    letraNombre: 7,
    letraPrecio: 12,
    letraCodigo: 6,
    lineasNombre: 1,
  },
  ROLLO_50X25: {
    ancho: 50,
    alto: 25,
    margen: 1.5,
    letraNombre: 7.5,
    letraPrecio: 13,
    letraCodigo: 6,
    lineasNombre: 1,
  },
  ROLLO_60X40: {
    ancho: 60,
    alto: 40,
    margen: 2,
    letraNombre: 9,
    letraPrecio: 18,
    letraCodigo: 7,
    lineasNombre: 2,
  },
  ROLLO_100X50: {
    ancho: 100,
    alto: 50,
    margen: 3,
    letraNombre: 13,
    letraPrecio: 28,
    letraCodigo: 9,
    lineasNombre: 2,
  },
} as const satisfies Record<string, Formato>;

export type CodigoFormato = keyof typeof FORMATOS;

export const CODIGOS_FORMATO = Object.keys(FORMATOS) as CodigoFormato[];
