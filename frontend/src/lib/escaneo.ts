import { isAxiosError } from 'axios'
import { useState } from 'react'
import { api } from '@/lib/api'
import type { LoteEscrito } from '@/lib/lotes'
import { mensajeDeError } from '@/lib/permisos'
import { aTextoCantidad, leerCantidad } from '@/lib/productos'
import { conVariante, type ProductoEnStock } from '@/lib/stock'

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
> & {
  // Lo que está apartado para clientes (HU-02-42). Solo donde no se puede sacar.
  reservado?: string
  // Lo que suma: 1 o, con el código de un bulto, lo que trae (HU-02-09). Solo al escanearlo.
  unidades?: string
  // Se lleva por lote, con fecha de vencimiento (HU-02-39).
  controlaVencimiento: boolean
  // "Caja x 12". null = es el código del producto suelto.
  presentacion?: string | null
}

// "Gaseosa" o, si se escaneó el bulto, "Gaseosa, Caja x 12".
export const loEscaneado = (producto: ProductoEscaneado) =>
  [conVariante(producto), producto.presentacion].filter(Boolean).join(', ')

// Un producto de la lista, con la cantidad como se escribe.
export type Linea = {
  producto: ProductoEscaneado
  texto: string
  // Con control de vencimiento (HU-02-39): de qué lotes es lo que entra, o de cuál sale.
  lotes?: LoteEscrito[]
  loteId?: string
}

export type Rechazado = { codigo: string; mensaje: string; noExiste: boolean }

// El primero de la lista es el último que se agregó. Si ya estaba, se suma.
export function sumarProducto(lineas: Linea[], producto: ProductoEscaneado): Linea[] {
  const suma = Number(producto.unidades ?? 1)
  if (!lineas.some((l) => l.producto.id === producto.id)) {
    return [{ producto, texto: aTextoCantidad(String(suma)) }, ...lineas]
  }
  return lineas.map((linea) => {
    if (linea.producto.id !== producto.id) return linea
    const cantidad = (leerCantidad(linea.texto) ?? 0) + suma
    // Sin los errores de redondeo de 0,1 + 0,2. El stock también se actualiza.
    return { ...linea, producto, texto: aTextoCantidad(cantidad.toFixed(3)) }
  })
}

// Lo que se escanea, de a un código. Se puede escanear de corrido, sin esperar la
// respuesta.
export function useCodigos<T>(
  buscar: (codigo: string) => Promise<T>,
  onEncontrado: (encontrado: T) => void,
) {
  const [buscando, setBuscando] = useState(0)
  const [ultimo, setUltimo] = useState<T | null>(null)
  // Quedan a la vista hasta que se descartan: escaneando rápido, pasarían de largo.
  const [rechazados, setRechazados] = useState<Rechazado[]>([])
  const descartar = (codigo: string) =>
    setRechazados((antes) => antes.filter((r) => r.codigo !== codigo))

  const escanear = async (codigo: string) => {
    setBuscando((n) => n + 1)
    try {
      const encontrado = await buscar(codigo)
      onEncontrado(encontrado)
      setUltimo(encontrado)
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

// Junta en una lista lo que se escanea en una sucursal, con lo que hay: sirve para
// ajustes y transferencias.
export const useEscaneo = (
  sucursalId: string,
  onLineas: (cambiar: (antes: Linea[]) => Linea[]) => void,
  // Cada operación tiene la suya, con su permiso.
  ruta = '/stock/por-codigo',
) =>
  useCodigos(
    async (codigo) =>
      (await api.get<ProductoEscaneado>(ruta, { params: { codigo, sucursalId } })).data,
    (producto) => onLineas((antes) => sumarProducto(antes, producto)),
  )
