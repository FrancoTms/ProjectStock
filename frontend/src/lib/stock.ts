import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import type { CategoriaDeProducto } from '@/lib/categorias'
import type { Presentacion } from '@/lib/presentaciones'
import { leerFiltrosComunes, type UnidadMedida } from '@/lib/productos'

// Los mismos que el backend (src/stock/niveles.ts), del más urgente al normal.
export const NIVELES = {
  sin: { nombre: 'Sin stock', estilo: 'bg-red-50 text-red-800' },
  critico: { nombre: 'Crítico', estilo: 'bg-orange-100 text-orange-900' },
  bajo: { nombre: 'Bajo', estilo: 'bg-amber-50 text-amber-900' },
  normal: { nombre: 'Normal', estilo: 'bg-muted text-muted-foreground' },
} as const

export type Nivel = keyof typeof NIVELES

// Un stock negativo también es "sin stock", pero se marca aparte (HU-02-28).
export const EN_NEGATIVO = { nombre: 'Negativo', estilo: 'bg-red-700 text-white' }

// Por qué se ajusta a mano (HU-02-25). Los mismos que el backend (ajustar-stock.dto.ts).
export const MOTIVOS_AJUSTE = {
  ERROR_DE_CARGA: 'Error de carga',
  DIFERENCIA_DE_RECUENTO: 'Diferencia de recuento',
  DEVOLUCION: 'Devolución',
  OTRO: 'Otro',
} as const

export type MotivoDeAjuste = keyof typeof MOTIVOS_AJUSTE

// Qué se perdió o se usó (HU-02-26). Los mismos que el backend (mermas.dto.ts).
export const MERMAS_A_MANO = {
  ROTURA: 'Rotura',
  VENCIDO: 'Vencido',
  ROBO: 'Robo',
  CONSUMO_INTERNO: 'Consumo interno',
} as const

export type MermaAMano = keyof typeof MERMAS_A_MANO

// También lo que no llegó en una transferencia (HU-02-32).
export const TIPOS_MERMA = { ...MERMAS_A_MANO, FALTANTE: 'Faltante' } as const

export type TipoMerma = keyof typeof TIPOS_MERMA

// Los de cualquier movimiento (MotivoMovimiento).
export const MOTIVOS = { ...MOTIVOS_AJUSTE, ...TIPOS_MERMA }

export type Motivo = keyof typeof MOTIVOS

// Los mismos que el backend (TipoMovimiento).
export const TIPOS_MOVIMIENTO = {
  CARGA_INICIAL: 'Carga inicial',
  AJUSTE: 'Ajuste',
  TRANSFERENCIA_SALIDA: 'Transferencia enviada',
  TRANSFERENCIA_ENTRADA: 'Transferencia recibida',
  TRANSFERENCIA_CANCELADA: 'Transferencia cancelada',
  TRANSFERENCIA_DIFERENCIA: 'Diferencia de transferencia',
  MERMA: 'Merma',
  ANULACION: 'Anulación',
} as const

export type TipoMovimiento = keyof typeof TIPOS_MOVIMIENTO

export const CODIGOS_NIVEL = Object.keys(NIVELES) as Nivel[]

type Cantidades = {
  // El stock físico.
  cantidad: string
  // Lo apartado para clientes (HU-02-42), y lo que queda: el stock menos lo reservado.
  // Negativo = se perdió algo que estaba reservado.
  reservado: string
  disponible: string
  // null = sin definir.
  minimo: string | null
  maximo: string | null
  // Lo que falta para llegar al máximo; null = no hace falta o no tiene máximo.
  reponer: string | null
  nivel: Nivel
}

// Lo que está en camino, aparte del stock hasta que se recibe (HU-02-41).
export type ResumenPorLlegar = {
  cantidad: string
  entregas: number
  // La de la primera: "2027-01-31". null = sin indicar.
  fechaEstimada: string | null
  // Alguna tendría que haber llegado antes de hoy.
  atrasada: boolean
}

export type StockDeSucursal = Cantidades & {
  id: string
  nombre: string
  // Góndola o estante (HU-02-43). null = sin cargar.
  ubicacion: string | null
}

// Cada variante es uno más: tiene su stock y su mínimo.
export type ProductoEnStock = Cantidades & {
  id: string
  sku: string
  nombre: string
  variante: string | null
  unidadMedida: UnidadMedida
  categoria: CategoriaDeProducto | null
  // null = sin cargar, o se ven varias sucursales: cada una tiene la suya.
  ubicacion: string | null
  // null = nada en camino a las sucursales que se ven.
  porLlegar: ResumenPorLlegar | null
  // Solo si se ven varias sucursales juntas: lo de arriba es el total.
  sucursales: (StockDeSucursal & { porLlegar: ResumenPorLlegar | null })[]
}

// "Remera (M / Rojo)"; un producto simple, solo con su nombre.
export const conVariante = ({ nombre, variante }: Pick<ProductoEnStock, 'nombre' | 'variante'>) =>
  variante ? `${nombre} (${variante})` : nombre

export type Inventario = {
  productos: ProductoEnStock[]
  total: number
  pagina: number
  paginas: number
  // false = no hay ningún producto activo.
  hayProductos: boolean
}

// "" = por nombre.
export type OrdenDeStock = '' | 'ubicacion'

export type FiltrosStock = {
  buscar: string
  // El id. Una principal incluye sus subcategorías.
  categoria: string
  // "" = todos.
  estado: Nivel | ''
  orden: OrdenDeStock
  pagina: number
}

// Los filtros van en la dirección, como en el listado de productos.
export const leerFiltrosStock = (params: URLSearchParams): FiltrosStock => ({
  ...leerFiltrosComunes(params),
  estado: CODIGOS_NIVEL.find((nivel) => nivel === params.get('estado')) ?? '',
  orden: params.get('orden') === 'ubicacion' ? 'ubicacion' : '',
})

export function aDireccionStock({ pagina, ...filtros }: FiltrosCritico & Partial<FiltrosStock>) {
  const params = new URLSearchParams()
  for (const [campo, valor] of Object.entries(filtros)) {
    if (valor) params.set(campo, valor)
  }
  if (pagina > 1) params.set('pagina', String(pagina))
  return params
}

// Stock de la sucursal elegida en la barra superior o de todas (HU-02-23).
export const useStock = (filtros: FiltrosStock) =>
  useQuery({
    queryKey: ['stock', filtros],
    queryFn: async () => (await api.get<Inventario>('/stock', { params: filtros })).data,
    // Mientras llega lo nuevo queda lo anterior, sin parpadeos.
    placeholderData: keepPreviousData,
  })

// Los de la dirección, sin el estado ni el orden.
export type FiltrosCritico = Omit<FiltrosStock, 'estado' | 'orden'>

// Lo que hay que reponer en esas mismas sucursales, primero lo más urgente (HU-02-37).
// En cada producto vienen solo las sucursales donde falta.
export const useStockCritico = (filtros: FiltrosCritico) =>
  useQuery({
    queryKey: ['stock', 'critico', filtros],
    queryFn: async () => (await api.get<Inventario>('/stock/critico', { params: filtros })).data,
    placeholderData: keepPreviousData,
  })

export type AlertaDeStock = Pick<ProductoEnStock, 'cantidad' | 'nivel'> & {
  // El id es el que se abre: en una variante, el del producto que la agrupa.
  producto: Pick<ProductoEnStock, 'id' | 'nombre' | 'variante' | 'sku' | 'unidadMedida'>
  sucursal: string
  minimo: string
  desde: string
}

type Alertas = { alertas: AlertaDeStock[]; total: number; pagina: number; paginas: number }

// Alertas de stock mínimo activas en esas mismas sucursales (HU-02-36): se abren con un
// movimiento y se resuelven solas.
export const useAlertasStock = (filtros: FiltrosCritico) =>
  useQuery({
    queryKey: ['stock', 'alertas', filtros],
    queryFn: async () => (await api.get<Alertas>('/stock/alertas', { params: filtros })).data,
    placeholderData: keepPreviousData,
  })

// Una entrega en camino a una sucursal.
export type EntregaPorLlegar = Pick<
  ResumenPorLlegar,
  'cantidad' | 'fechaEstimada' | 'atrasada'
> & {
  sucursalId: string
  // A dónde llega y de dónde viene.
  sucursal: string
  origen: string
  transferenciaId: string
}

type PorLlegar = {
  // El id es el que se abre: en una variante, el del producto que la agrupa.
  entregas: (EntregaPorLlegar & { producto: AlertaDeStock['producto'] })[]
  total: number
  atrasadas: number
  pagina: number
  paginas: number
}

// Lo que está en camino a esas mismas sucursales, primero lo que llega antes (HU-02-41).
export const usePorLlegar = (filtros: FiltrosCritico) =>
  useQuery({
    queryKey: ['stock', 'por-llegar', filtros],
    queryFn: async () => (await api.get<PorLlegar>('/stock/por-llegar', { params: filtros })).data,
    placeholderData: keepPreviousData,
  })

export type ProductoPorCargar = Pick<
  ProductoEnStock,
  'id' | 'sku' | 'nombre' | 'variante' | 'unidadMedida' | 'categoria' | 'cantidad'
> & {
  // Se carga por lote, con fecha de vencimiento (HU-02-39).
  controlaVencimiento: boolean
  // true = ya no lleva carga inicial en esa sucursal: se corrige con un ajuste.
  conMovimientos: boolean
  // Los bultos en los que se puede cargar (HU-02-09).
  presentaciones: Presentacion[]
}

export type FiltrosCarga = FiltrosCritico

// Los productos de una sucursal, primero los que faltan cargar (HU-02-24).
export const useCargaInicial = (sucursalId: string, filtros: FiltrosCarga) =>
  useQuery({
    queryKey: ['stock', 'carga-inicial', sucursalId, filtros],
    queryFn: async () =>
      (
        await api.get<Omit<Inventario, 'productos'> & { productos: ProductoPorCargar[] }>(
          '/stock/carga-inicial',
          { params: { ...filtros, sucursalId } },
        )
      ).data,
    enabled: !!sucursalId,
    // De otra sucursal no: mostraría las cantidades equivocadas.
    placeholderData: (anterior, consulta) =>
      consulta?.queryKey[2] === sucursalId ? anterior : undefined,
  })
