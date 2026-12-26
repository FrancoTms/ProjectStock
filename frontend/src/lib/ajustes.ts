import { enUnidades, type Presentacion } from '@/lib/presentaciones'
import { leerCantidad, type UnidadMedida } from '@/lib/productos'

// Las cuentas del ajuste de stock, de un producto (HU-02-25) o de varios (HU-02-20).

export const OPERACIONES = {
  SUMAR: { nombre: 'Sumar', campo: 'Cantidad que entra' },
  RESTAR: { nombre: 'Restar', campo: 'Cantidad que sale' },
  FIJAR: { nombre: 'Fijar', campo: 'Cantidad que hay' },
} as const

export type Operacion = keyof typeof OPERACIONES

export const CODIGOS_OPERACION = Object.keys(OPERACIONES) as Operacion[]

// El mismo que el backend (ajustar-stock.dto.ts).
export const LARGO_OBSERVACION = 300

function resultadoDe(operacion: Operacion, actual: number, cantidad: number) {
  if (operacion === 'FIJAR') return cantidad
  const queda = operacion === 'SUMAR' ? actual + cantidad : actual - cantidad
  // Sin los errores de redondeo de 0,1 + 0,2.
  return Number(queda.toFixed(3))
}

// Cómo quedaría el stock con lo que se escribió: en la unidad del producto o, si se eligió
// una presentación, en bultos (HU-02-09).
export function calcularAjuste(
  operacion: Operacion,
  texto: string,
  actual: number,
  unidad: UnidadMedida,
  presentacion: Presentacion | null = null,
) {
  const escrita = leerCantidad(texto)
  const noEntera =
    (unidad === 'UNIDAD' || !!presentacion) && escrita !== null && !Number.isInteger(escrita)
  const cantidad = presentacion && !noEntera ? enUnidades(texto, presentacion) : escrita
  const queda = cantidad === null || noEntera ? null : resultadoDe(operacion, actual, cantidad)
  const sinCambios = queda === actual
  let error: string | undefined
  if (cantidad === null) error = 'Ingresá un número, con hasta 3 decimales'
  else if (noEntera) {
    error = `Va por ${presentacion ? 'bulto' : 'unidad'}: tiene que ser un número entero`
  }
  else if (sinCambios) {
    error = operacion === 'FIJAR' ? 'El stock ya es esa cantidad' : 'Tiene que ser mayor que 0'
  }
  return {
    // Tal como se escribió: en bultos, si se eligió una presentación.
    escrita,
    // En la unidad del producto.
    cantidad,
    // null = lo que se escribió no es válido.
    queda,
    sinCambios,
    error,
    // Reponer un negativo siempre se puede, aunque no alcance a salir.
    enNegativo: queda !== null && queda < 0 && queda < actual,
  }
}
