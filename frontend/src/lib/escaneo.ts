import { isAxiosError } from 'axios'
import { useState } from 'react'
import { api } from '@/lib/api'
import { mensajeDeError } from '@/lib/permisos'
import { aTextoCantidad, leerCantidad } from '@/lib/productos'
import type { ProductoEnStock } from '@/lib/stock'

// Búsqueda con lector de códigos de barras (HU-02-20). El lector escribe como un
// teclado y termina con Enter.

// Ningún producto tiene ese código: se puede ofrecer crearlo.
export const codigoSinProducto = (error: unknown) =>
  isAxiosError<{ codigo?: string }>(error) &&
  error.response?.data?.codigo === 'CODIGO_SIN_PRODUCTO'

// Un código de barras no tiene espacios ni pasa los 50 caracteres (campos.ts).
export const puedeSerCodigo = (texto: string) => /^\S{1,50}$/.test(texto)

export const rutaCrearConCodigo = (codigo: string) =>
  `/productos/nuevo?${new URLSearchParams({ codigo })}`

// El producto que tiene exactamente ese código o SKU, para abrir su detalle.
export const buscarPorCodigo = async (codigo: string) =>
  (await api.get<{ id: string }>('/productos/por-codigo', { params: { codigo } })).data

export type ProductoEscaneado = Pick<
  ProductoEnStock,
  'id' | 'sku' | 'nombre' | 'variante' | 'unidadMedida' | 'cantidad'
>

// Un producto de la lista, con la cantidad como se escribe.
export type Linea = { producto: ProductoEscaneado; texto: string }

export type Rechazado = { codigo: string; mensaje: string; noExiste: boolean }

// El primero de la lista es el último que se agregó. Si ya estaba, suma 1.
export function sumarUno(lineas: Linea[], producto: ProductoEscaneado): Linea[] {
  if (!lineas.some((l) => l.producto.id === producto.id)) {
    return [{ producto, texto: '1' }, ...lineas]
  }
  return lineas.map((linea) => {
    if (linea.producto.id !== producto.id) return linea
    const cantidad = (leerCantidad(linea.texto) ?? 0) + 1
    // Sin los errores de redondeo de 0,1 + 1. El stock también se actualiza.
    return { producto, texto: aTextoCantidad(cantidad.toFixed(3)) }
  })
}

// Junta en una lista lo que se escanea en una sucursal: sirve para ajustes,
// transferencias y recuentos. Se puede escanear de corrido, sin esperar la respuesta.
export function useEscaneo(
  sucursalId: string,
  onLineas: (cambiar: (antes: Linea[]) => Linea[]) => void,
  // Cada operación tiene la suya, con su permiso.
  ruta = '/stock/por-codigo',
) {
  const [buscando, setBuscando] = useState(0)
  const [ultimo, setUltimo] = useState<ProductoEscaneado | null>(null)
  // Quedan a la vista hasta que se descartan: escaneando rápido, pasarían de largo.
  const [rechazados, setRechazados] = useState<Rechazado[]>([])
  const descartar = (codigo: string) =>
    setRechazados((antes) => antes.filter((r) => r.codigo !== codigo))

  const escanear = async (codigo: string) => {
    setBuscando((n) => n + 1)
    try {
      const { data } = await api.get<ProductoEscaneado>(ruta, {
        params: { codigo, sucursalId },
      })
      onLineas((antes) => sumarUno(antes, data))
      setUltimo(data)
      descartar(codigo)
    } catch (error) {
      const rechazado = {
        codigo,
        mensaje: mensajeDeError(error, `No pudimos buscar el código ${codigo}: escanealo de nuevo`),
        noExiste: codigoSinProducto(error),
      }
      setRechazados((antes) => [rechazado, ...antes.filter((r) => r.codigo !== codigo)])
    } finally {
      setBuscando((n) => n - 1)
    }
  }

  return { escanear, buscando: buscando > 0, ultimo, rechazados, descartar }
}
