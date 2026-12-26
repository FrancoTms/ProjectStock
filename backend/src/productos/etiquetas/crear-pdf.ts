import PDFDocument from 'pdfkit';
import { barrasDe, moduloPara } from './barras.js';
import { A4, type Formato } from './formatos.js';

export const TIPO_PDF = 'application/pdf';

export type Etiqueta = {
  nombre: string;
  // "M / Rojo". null = un producto simple.
  variante: string | null;
  // Ya con la moneda: "$ 1.500,00".
  precio: string;
  codigo: string;
  cantidad: number;
};

// Una lista para dibujar todas las veces que haga falta.
type Preparada = Etiqueta & ReturnType<typeof barrasDe> & { modulo: number };

const NORMAL = 'Helvetica';
const NEGRITA = 'Helvetica-Bold';

// De milímetros a puntos tipográficos.
const mm = (milimetros: number) => (milimetros * 72) / 25.4;

// La letra del PDF tiene los caracteres del español y los idiomas cercanos. De los demás
// queda la letra sin su tilde o, si no hay, nada.
const paraImprimir = (texto: string) =>
  [...texto.normalize('NFC')]
    .map((letra) => {
      if (SE_IMPRIME.test(letra)) return letra;
      const sola = letra.normalize('NFD')[0];
      return SE_IMPRIME.test(sola) ? sola : '';
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
const SE_IMPRIME = /^[ -~\u00A0-\u00FF€‘’“”–—•…™]$/;

// Los códigos que no entran en ese tamaño de forma que se puedan leer.
export const sinLugar = (codigos: string[], formato: Formato) =>
  codigos.filter(
    (codigo) => moduloPara(barrasDe(codigo).total, formato) === null,
  );

// Un PDF con las etiquetas, en el orden en que vienen (HU-02-22): en hojas A4 o, si es un
// rollo, con una página por etiqueta. Antes hay que controlar que entren con sinLugar().
export async function crearPdf(etiquetas: Etiqueta[], formato: Formato) {
  const { ancho, alto, hoja } = formato;
  const pagina = hoja ? A4 : { ancho, alto };
  const doc = new PDFDocument({
    size: [mm(pagina.ancho), mm(pagina.alto)],
    margin: 0,
    autoFirstPage: false,
    info: { Title: 'Etiquetas' },
  });
  const partes: Buffer[] = [];
  const terminado = new Promise<void>((listo, error) => {
    doc.on('data', (parte: Buffer) => partes.push(parte));
    doc.on('end', listo);
    doc.on('error', error);
  });

  const { columnas, filas, izquierda, arriba, paso } = hoja ?? {
    columnas: 1,
    filas: 1,
    izquierda: 0,
    arriba: 0,
    paso: 0,
  };
  let lugar = 0;
  for (const etiqueta of etiquetas) {
    const lista = preparar(etiqueta, formato);
    for (let i = 0; i < etiqueta.cantidad; i++) {
      const enLaPagina = lugar++ % (columnas * filas);
      if (enLaPagina === 0) doc.addPage();
      dibujar(
        doc,
        lista,
        formato,
        mm(izquierda + (enLaPagina % columnas) * paso),
        mm(arriba + Math.floor(enLaPagina / columnas) * alto),
      );
    }
  }
  doc.end();
  await terminado;
  return Buffer.concat(partes);
}

function preparar(etiqueta: Etiqueta, formato: Formato): Preparada {
  const barras = barrasDe(etiqueta.codigo);
  const modulo = moduloPara(barras.total, formato);
  if (modulo === null) {
    throw new Error(`El código ${etiqueta.codigo} no entra en la etiqueta`);
  }
  return {
    ...etiqueta,
    ...barras,
    modulo: mm(modulo),
    nombre: paraImprimir(etiqueta.nombre),
    variante: etiqueta.variante && paraImprimir(etiqueta.variante),
    precio: paraImprimir(etiqueta.precio),
  };
}

// De arriba a abajo: el nombre, la variante, el precio, las barras y el código.
function dibujar(
  doc: PDFKit.PDFDocument,
  { nombre, variante, precio, codigo, anchos, total, modulo }: Preparada,
  formato: Formato,
  x: number,
  y: number,
) {
  const { letraNombre, letraPrecio, letraCodigo, lineasNombre } = formato;
  const margen = mm(formato.margen);
  const ancho = mm(formato.ancho) - 2 * margen;
  const izquierda = x + margen;
  const abajo = y + mm(formato.alto) - margen;
  let linea = y + margen;

  // Lo que no entra se corta con puntos suspensivos.
  const escribir = (texto: string, lineas: number) => {
    const alto = doc.currentLineHeight(true);
    doc.text(texto, izquierda, linea, {
      width: ancho,
      height: alto * lineas,
      align: 'center',
      ellipsis: true,
    });
    linea = doc.y;
  };
  // Un texto que tiene que verse entero: si no entra, se achica.
  const enUnaLinea = (texto: string, letra: number, donde: number) => {
    doc.fontSize(letra);
    const mide = doc.widthOfString(texto);
    if (mide > ancho) doc.fontSize((letra * ancho) / mide);
    doc.text(texto, izquierda + (ancho - Math.min(mide, ancho)) / 2, donde, {
      lineBreak: false,
    });
  };

  doc.fillColor('black').font(NORMAL).fontSize(letraNombre);
  // Sin variante, su renglón queda para el nombre.
  escribir(nombre, variante ? lineasNombre : lineasNombre + 1);
  if (variante) escribir(variante, 1);
  doc.font(NEGRITA);
  enUnaLinea(precio, letraPrecio, linea);
  linea += letraPrecio * 1.15;

  doc.font(NORMAL);
  const texto = abajo - letraCodigo;
  enUnaLinea(codigo, letraCodigo, texto);

  let barra = x + (mm(formato.ancho) - total * modulo) / 2;
  anchos.forEach((modulos, i) => {
    // Las impares son los espacios.
    if (i % 2 === 0) {
      doc.rect(barra, linea, modulos * modulo, texto - mm(0.5) - linea);
    }
    barra += modulos * modulo;
  });
  doc.fill();
}
