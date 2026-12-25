// Los códigos de barras de un producto o de una variante (HU-02-19). El mismo tope está
// en backend/src/productos/dto/campos.ts.
const MAX_CODIGOS = 20

// Lo que se escribió y todavía no se sumó también cuenta: con un solo código alcanza con
// escribirlo.
export type CodigosEditados = { lista: string[]; texto: string }

export const SIN_CODIGOS: CodigosEditados = { lista: [], texto: '' }

export const aCodigosEditados = (lista: string[]): CodigosEditados => ({ lista, texto: '' })

export const listaDeCodigos = ({ lista, texto }: CodigosEditados) =>
  texto.trim() ? [...lista, texto.trim()] : lista

// La misma cuenta que backend/src/productos/codigos-barras.ts. EAN-8, UPC (12) y EAN-13:
// el último número verifica a los demás, que valen 3 y 1 alternados desde la derecha.
const verifica = (codigo: string) =>
  [...codigo].reverse().reduce((total, n, i) => total + Number(n) * (i % 2 ? 3 : 1), 0) % 10 === 0

// Un UPC-E es un UPC de 12 al que se le sacaron ceros: verifica el largo.
const expandirUpcE = (codigo: string) => {
  const [sistema, a, b, c, d, e, ultimo, verificador] = codigo
  const medio =
    ultimo <= '2'
      ? `${a}${b}${ultimo}0000${c}${d}${e}`
      : ultimo === '3'
        ? `${a}${b}${c}00000${d}${e}`
        : ultimo === '4'
          ? `${a}${b}${c}${d}00000${e}`
          : `${a}${b}${c}${d}${e}0000${ultimo}`
  return `${sistema}${medio}${verificador}`
}

const verificadorCorrecto = (codigo: string) =>
  !/^(\d{8}|\d{12,13})$/.test(codigo) ||
  verifica(codigo) ||
  (/^[01]\d{7}$/.test(codigo) && verifica(expandirUpcE(codigo)))

// Qué tiene mal el que se está escribiendo. Los de la lista ya se controlaron.
export function errorDeCodigos({ lista, texto }: CodigosEditados) {
  const codigo = texto.trim()
  if (!codigo) return undefined
  if (/\s/.test(codigo)) return 'No puede tener espacios'
  if (codigo.length > 50) return 'No puede superar los 50 caracteres'
  if (lista.some((otro) => otro.toLowerCase() === codigo.toLowerCase())) return 'Ya está cargado'
  if (lista.length >= MAX_CODIGOS) return `Se pueden cargar hasta ${MAX_CODIGOS}`
  if (!verificadorCorrecto(codigo)) {
    return 'El último número no coincide con los demás: revisalo o escanealo de nuevo. Si es un código interno, sumale una letra.'
  }
}

export const sumarCodigo = (codigos: CodigosEditados) => aCodigosEditados(listaDeCodigos(codigos))
