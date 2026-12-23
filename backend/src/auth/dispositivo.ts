// El orden importa: Edge, Opera y Samsung también dicen "Chrome", y casi todos
// dicen "Safari".
const NAVEGADORES: [RegExp, string][] = [
  [/Edg(e|A|iOS)?\//, 'Edge'],
  [/OPR\/|OPiOS\/|OPT\//, 'Opera'],
  [/SamsungBrowser\//, 'Samsung Internet'],
  [/Firefox\/|FxiOS\//, 'Firefox'],
  [/Chrome\/|CriOS\//, 'Chrome'],
  [/Safari\//, 'Safari'],
];

// Android también dice "Linux", y iPhone y iPad dicen "Mac OS X".
const SISTEMAS: [RegExp, string][] = [
  [/iPhone/, 'iPhone'],
  [/iPad/, 'iPad'],
  [/Android/, 'Android'],
  [/Windows/, 'Windows'],
  [/Macintosh/, 'Mac'],
  [/CrOS/, 'ChromeOS'],
  [/Linux/, 'Linux'],
];

const buscar = (opciones: [RegExp, string][], texto: string) =>
  opciones.find(([patron]) => patron.test(texto))?.[1];

// "Chrome en Windows", a partir del User-Agent. Es orientativo, para que la
// persona reconozca sus sesiones: el navegador puede mandar cualquier cosa.
// null = no se reconoce.
export function describirDispositivo(userAgent = ''): string | null {
  const partes = [buscar(NAVEGADORES, userAgent), buscar(SISTEMAS, userAgent)];
  return partes.filter(Boolean).join(' en ') || null;
}
