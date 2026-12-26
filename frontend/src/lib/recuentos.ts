import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { leerFiltrosComunes, type UnidadMedida } from '@/lib/productos'
import type { OrdenDeStock } from '@/lib/stock'

// Los mismos que el backend (EstadoRecuento).
export const ESTADOS_RECUENTO = {
  EN_CURSO: { nombre: 'En curso', estilo: 'bg-amber-50 text-amber-900' },
  // Ya se contó: falta revisar las diferencias (HU-02-34).
  FINALIZADO: { nombre: 'Por aprobar', estilo: 'bg-blue-50 text-blue-900' },
  APROBADO: { nombre: 'Aprobado', estilo: 'bg-green-50 text-green-800' },
  DESCARTADO: { nombre: 'Descartado', estilo: 'bg-muted text-muted-foreground' },
  CANCELADO: { nombre: 'Cancelado', estilo: 'bg-muted text-muted-foreground' },
} as const

export type EstadoRecuento = keyof typeof ESTADOS_RECUENTO

export const CODIGOS_ESTADO = Object.keys(ESTADOS_RECUENTO) as EstadoRecuento[]

// El mismo que el backend (recuentos.dto.ts).
export const MAXIMO_SELECCION = 500

export type Alcance = 'TOTAL' | 'CATEGORIA' | 'SELECCION'

type Recuento = {
  id: string
  estado: EstadoRecuento
  alcance: Alcance
  // Solo si es por categoría.
  categoria: string | null
  sucursal: { id: string; nombre: string }
  ocultarStock: boolean
  iniciadoPor: string
  creadoEn: string
  // Quién lo finalizó o lo canceló. null = sigue en curso.
  cerradoPor: string | null
  cerradoEn: string | null
  // Quién lo aprobó o lo descartó. null = no se resolvió.
  resueltoPor: string | null
  resueltoEn: string | null
  // Cuántos hay en la lista y cuántos ya se contaron.
  productos: number
  contados: number
}

export type RecuentoListado = Recuento

// Productos en los que lo contado no coincide con el sistema.
export type Diferencias = {
  faltan: number
  sobran: number
  // A cuántos se les ajustó el stock después de contarlos.
  ajustados: number
  // A costo. No vienen sin permiso para verlo.
  valorFaltante?: string
  valorSobrante?: string
  // Los que no suman, porque no tienen costo cargado.
  sinCosto?: number
}

export type RecuentoDetallado = Recuento & {
  observacion: string | null
  // false = la cantidad del sistema está oculta para quien lo mira.
  veStock: boolean
  puedeContar: boolean
  // null = no se terminó de contar, o no las puede ver.
  diferencias: Diferencias | null
  // Aprobarlo, volver a contar o descartarlo.
  puedeResolver: boolean
}

export type ProductoAContar = {
  id: string
  sku: string
  nombre: string
  variante: string | null
  unidadMedida: UnidadMedida
  // null = sin contar.
  contado: string | null
  contadoEn: string | null
  // Quiénes lo contaron.
  contadores: string[]
  // Góndola o estante en esa sucursal (HU-02-43). null = sin cargar.
  ubicacion: string | null
  // No estaba en la lista: se sumó al escanearlo.
  agregado: boolean
  // Al revisarlo se pidió volver a contarlo.
  recontar: boolean
  // Lo que decía el sistema al contarlo o, si falta, lo que hay ahora. No viene si está
  // oculta.
  stock?: string | null
  // Lo que hay ahora y si se le ajustó el stock después de contarlo. Solo por aprobar.
  hay?: string
  ajustado?: boolean
  // null = sin costo cargado. No viene sin permiso para verlo.
  costo?: string | null
}

export type ProductoElegible = Pick<
  ProductoAContar,
  'id' | 'sku' | 'nombre' | 'variante' | 'unidadMedida'
>

// "Todos los productos", "Ropa › Remeras".
export const queSeCuenta = ({ alcance, categoria }: Pick<Recuento, 'alcance' | 'categoria'>) =>
  alcance === 'TOTAL'
    ? 'Todos los productos'
    : alcance === 'CATEGORIA'
      ? (categoria ?? 'Una categoría')
      : 'Productos elegidos'

// Lo contado menos lo que decía el sistema. null = falta alguno de los dos.
export function diferenciaDe({ contado, stock }: ProductoAContar) {
  if (contado === null || stock == null) return null
  // Sin los errores de redondeo de 0,3 - 0,1.
  return Number((Number(contado) - Number(stock)).toFixed(3))
}

// Lo que vale la diferencia, a costo. null = falta alguno de los datos.
export function valorDe(producto: ProductoAContar) {
  const diferencia = diferenciaDe(producto)
  if (diferencia === null || producto.costo == null) return null
  return Number((diferencia * Number(producto.costo)).toFixed(2))
}

type Pagina = { total: number; pagina: number; paginas: number }

export type FiltrosRecuentos = { estado: EstadoRecuento | ''; pagina: number }

// Los filtros van en la dirección. Lo que no es válido se ignora.
export const leerFiltrosRecuentos = (params: URLSearchParams): FiltrosRecuentos => ({
  estado: CODIGOS_ESTADO.find((estado) => estado === params.get('estado')) ?? '',
  pagina: leerFiltrosComunes(params).pagina,
})

export function aDireccionRecuentos({ estado, pagina }: FiltrosRecuentos) {
  const params = new URLSearchParams()
  if (estado) params.set('estado', estado)
  if (pagina > 1) params.set('pagina', String(pagina))
  return params
}

// Los de la sucursal elegida en la barra superior, o los de todas (HU-02-33).
export const useRecuentos = (filtros: FiltrosRecuentos) =>
  useQuery({
    queryKey: ['recuentos', 'lista', filtros],
    queryFn: async () =>
      (
        await api.get<Pagina & { recuentos: RecuentoListado[] }>('/stock/recuentos', {
          params: filtros,
        })
      ).data,
    // Mientras llega lo nuevo queda lo anterior, sin parpadeos.
    placeholderData: keepPreviousData,
    // Mientras tanto pudo contar otra persona.
    refetchOnMount: 'always',
  })

// Cuántos productos entran en cada opción.
export const useOpcionesRecuento = () =>
  useQuery({
    queryKey: ['recuentos', 'opciones'],
    queryFn: async () =>
      (
        await api.get<{
          total: number
          categorias: { id: string; nombre: string; productos: number }[]
        }>('/stock/recuentos/opciones')
      ).data,
    refetchOnMount: 'always',
  })

export const useProductosParaContar = (buscar: string) =>
  useQuery({
    queryKey: ['recuentos', 'para-contar', buscar],
    queryFn: async () =>
      (await api.get<ProductoElegible[]>('/stock/recuentos/productos', { params: { buscar } }))
        .data,
    enabled: !!buscar,
    placeholderData: (anterior) => (buscar ? anterior : undefined),
  })

// Cada cuánto se muestra lo que cuentan los demás.
const INTERVALO = 10_000

export const useRecuento = (id: string) =>
  useQuery({
    queryKey: ['recuentos', id, 'datos'],
    queryFn: async () => (await api.get<RecuentoDetallado>(`/stock/recuentos/${id}`)).data,
    refetchOnMount: 'always',
    refetchInterval: ({ state }) => (state.data?.estado === 'EN_CURSO' ? INTERVALO : false),
  })

export type Avance = '' | 'SIN_CONTAR' | 'CONTADOS' | 'CON_DIFERENCIA' | 'AJUSTADOS'

export type FiltrosAContar = {
  buscar: string
  avance: Avance
  orden: OrdenDeStock
  pagina: number
}

export const useProductosAContar = (id: string, enCurso: boolean, filtros: FiltrosAContar) =>
  useQuery({
    queryKey: ['recuentos', id, 'productos', filtros],
    queryFn: async () =>
      (
        await api.get<Pagina & { productos: ProductoAContar[] }>(
          `/stock/recuentos/${id}/productos`,
          { params: filtros },
        )
      ).data,
    placeholderData: keepPreviousData,
    refetchOnMount: 'always',
    refetchInterval: enCurso ? INTERVALO : false,
  })
