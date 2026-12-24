// Lee un importe escrito a mano, a la argentina ("1.234,50") o con punto decimal
// ("1234.50"). Un punto seguido de tres cifras separa miles: los importes no tienen
// tres decimales. null = no es un importe válido.
export function leerImporte(texto: string): number | null {
  const limpio = texto.replace(/[\s$]/g, '')
  if (/^(\d+|\d{1,3}(\.\d{3})+)(,\d{1,2})?$/.test(limpio)) {
    return Number(limpio.replaceAll('.', '').replace(',', '.'))
  }
  return /^\d+\.\d{1,2}$/.test(limpio) ? Number(limpio) : null
}
