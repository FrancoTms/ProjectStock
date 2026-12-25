import { useMutation, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { api } from '@/lib/api'
import { leerImporte } from '@/lib/importes'

// Actualización masiva de precios (HU-02-12).

// Los mismos topes que el backend (actualizar-precios.dto.ts).
export const MAXIMO_SELECCION = 500
const PORCENTAJE_MAXIMO = 1000
const MONTO_MAXIMO = 9_999_999_999

export type Que = 'COSTO' | 'PRECIO' | 'AMBOS'
export type Tipo = 'PORCENTAJE' | 'MONTO'

// A múltiplos de cuánto se redondea el precio de venta. 0 = queda con sus centavos.
export const REDONDEOS = [0, 1, 10, 50, 100, 500, 1000] as const

export const SENTIDOS = {
  CERCANO: 'Al más cercano',
  ARRIBA: 'Siempre para arriba',
  ABAJO: 'Siempre para abajo',
} as const

export type Sentido = keyof typeof SENTIDOS

export type PedidoPrecios = {
  alcance: 'FILTRO' | 'SELECCION'
  // Con FILTRO; vacío = todas.
  categoriaId: string
  marcaId: string
  // Los que se quitaron de la vista previa.
  excluidos: string[]
  // Con SELECCION.
  productoIds?: string[]
  que: Que
  tipo: Tipo
  // Negativo = baja.
  valor: number
  redondeo: number
  sentido: Sentido
}

export type Cambio<T = string> = { antes: T; despues: T }

type PrecioRevisado = {
  precio: Cambio
  // Los costos y los márgenes no vienen sin permiso para verlos.
  margen?: Cambio<string | null>
  bajoCosto?: boolean
}

export type ProductoRevisado = PrecioRevisado & {
  id: string
  nombre: string
  sku: string
  conVariantes: boolean
  // Por qué no se actualiza; null = se actualiza.
  problema: string | null
  // null = sin cargar.
  costo?: Cambio<string | null>
  // Solo las que tienen un precio propio: las demás siguen al del producto.
  variantes: (PrecioRevisado & { id: string; variante: string; sku: string })[]
}

export type RevisionPrecios = {
  // Va al confirmar: el backend controla que se guarde lo que se vio.
  huella: string
  resumen: { actualizar: number; sinCambiar: number; bajoCosto: number }
  filas: ProductoRevisado[]
}

// Cuánto cambia, escrito a mano: "10", "12,5 %" o "1.500".
export function leerCambio(texto: string, tipo: Tipo, baja: boolean) {
  const valor = leerImporte(tipo === 'PORCENTAJE' ? texto.replace('%', '') : texto)
  if (!valor) return { error: 'Ingresá un número mayor que 0, con hasta dos decimales' }
  if (tipo === 'PORCENTAJE' && baja && valor >= 100) {
    return { error: 'No se puede bajar un 100 % o más' }
  }
  if (tipo === 'PORCENTAJE' && valor > PORCENTAJE_MAXIMO) {
    return { error: 'El porcentaje puede ser de hasta 1.000 %' }
  }
  if (valor > MONTO_MAXIMO) return { error: 'El monto es demasiado alto' }
  return { valor: baja ? -valor : valor }
}

// Se pidió aumentar y, por el redondeo, alguno de sus precios baja; o al revés.
export const cambiaAlReves = ({ precio, variantes }: ProductoRevisado, valor: number) =>
  [precio, ...variantes.map((v) => v.precio)].some(
    ({ antes, despues }) => (Number(despues) - Number(antes)) * valor < 0,
  )

export const useRevisarPrecios = () =>
  useMutation({
    mutationFn: async (pedido: PedidoPrecios) =>
      (await api.post<RevisionPrecios>('/productos/actualizacion-precios/revision', pedido)).data,
  })

export function useActualizarPrecios() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (
      confirmado: PedidoPrecios & { huella: string; aunqueBajoCosto: boolean },
    ) =>
      (await api.post<{ actualizados: number }>('/productos/actualizacion-precios', confirmado))
        .data,
    onSuccess: () => {
      for (const clave of ['productos', 'stock', 'recuentos']) {
        void queryClient.invalidateQueries({ queryKey: [clave] })
      }
    },
  })
}

// Otra persona cambió algún producto después de la vista previa: no se actualizó nada.
export const cambiaronLosPrecios = (error: unknown) =>
  isAxiosError<{ codigo?: string }>(error) &&
  error.response?.data?.codigo === 'PRECIOS_CAMBIARON'
