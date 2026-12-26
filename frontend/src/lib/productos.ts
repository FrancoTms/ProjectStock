import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { useLocation } from 'react-router-dom'
import { api } from '@/lib/api'
import type { CategoriaDeProducto } from '@/lib/categorias'
import { descargar } from '@/lib/descargas'
import type { MarcaDeProducto } from '@/lib/marcas'
import type { NuevasVariantes } from '@/lib/variantes'

// Las mismas unidades que el backend (HU-02-08). por: "precio por kg".
export const UNIDADES = {
  UNIDAD: { nombre: 'Unidad', grupo: 'Por unidad', por: 'unidad' },
  KG: { nombre: 'Kilogramo (kg)', grupo: 'Por peso', por: 'kg' },
  G: { nombre: 'Gramo (g)', grupo: 'Por peso', por: 'g' },
  LITRO: { nombre: 'Litro (l)', grupo: 'Por volumen', por: 'litro' },
  ML: { nombre: 'Mililitro (ml)', grupo: 'Por volumen', por: 'ml' },
  METRO: { nombre: 'Metro (m)', grupo: 'Por longitud', por: 'metro' },
} as const

export type UnidadMedida = keyof typeof UNIDADES

export const CODIGOS_UNIDAD = Object.keys(UNIDADES) as UnidadMedida[]

const ABREVIATURAS: Record<Exclude<UnidadMedida, 'UNIDAD'>, string> = {
  KG: 'kg',
  G: 'g',
  LITRO: 'l',
  ML: 'ml',
  METRO: 'm',
}

const cantidades = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 3 })

// Toda cantidad de un producto se muestra con su unidad: "3 unidades", "0,5 kg".
// Llega como texto (Decimal).
export function formatearCantidad(cantidad: string | number, unidad: UnidadMedida) {
  const numero = Number(cantidad)
  const texto = cantidades.format(numero)
  if (unidad === 'UNIDAD') return `${texto} ${numero === 1 ? 'unidad' : 'unidades'}`
  return `${texto} ${ABREVIATURAS[unidad]}`
}

// Lee una cantidad escrita a mano: "1,5", "1.500" o "0.5". Como en los importes, un
// punto seguido de tres cifras separa miles, salvo después de un 0. null = no es válida.
export function leerCantidad(texto: string): number | null {
  const limpio = texto.trim()
  if (/^(\d+|[1-9]\d{0,2}(\.\d{3})+)(,\d{1,3})?$/.test(limpio)) {
    return Number(limpio.replaceAll('.', '').replace(',', '.'))
  }
  return /^(\d+\.\d{1,2}|0\.\d{3})$/.test(limpio) ? Number(limpio) : null
}

// Para editar una que ya está guardada: "1,5". Sin definir, vacío.
export const aTextoCantidad = (cantidad: string | null | undefined) =>
  cantidad ? String(Number(cantidad)).replace('.', ',') : ''

export const ALICUOTAS_IVA = ['0', '2.5', '5', '10.5', '21', '27'] as const

export type NuevoProducto = {
  nombre: string
  unidadMedida: UnidadMedida
  precioVenta: number
  // Vacío = lo genera el sistema.
  sku: string
  codigosBarras: string[]
  descripcion: string
  // Vacío = sin categoría.
  categoriaId: string
  // El nombre: si todavía no existe, se crea (HU-02-07). Vacío = sin marca.
  marca: string
  precioCosto: number | null
  alicuotaIva: number | null
  // Su stock se lleva por lote, con fecha de vencimiento (HU-02-39).
  controlaVencimiento: boolean
  // null = producto simple.
  variantes: NuevasVariantes | null
  // Ya se confirmó que se vende por debajo del costo (HU-02-11).
  aunqueBajoCosto?: boolean
}

export type ProductoCreado = {
  id: string
  sku: string
  nombre: string
  unidadMedida: UnidadMedida
  variantes: { id: string; variante: string; sku: string }[]
}

// Un producto con todo lo que se puede editar (HU-02-04).
export type ProductoEditable = {
  id: string
  sku: string
  nombre: string
  descripcion: string | null
  unidadMedida: UnidadMedida
  precioVenta: string
  // null = sin cargar. No viene si no tiene permiso para verlo.
  precioCosto?: string | null
  alicuotaIva: string | null
  controlaVencimiento: boolean
  // Cambia cada vez que se reemplaza; null = sin imagen (HU-02-10).
  imagen: string | null
  activo: boolean
  categoria: (CategoriaDeProducto & { id: string }) | null
  marca: MarcaDeProducto | null
  codigosBarras: string[]
  // Con variantes, el stock y los códigos de barras son de cada una.
  conVariantes: boolean
  // Qué distingue a las variantes, en orden: Talle, Color…
  atributos: string[]
  variantes: VarianteEditable[]
  // Con movimientos, la unidad de medida queda fija (HU-02-08).
  tieneMovimientos: boolean
  // La versión: si cambió desde que se abrió, el backend rechaza la edición.
  actualizadoEn: string
}

export type VarianteEditable = {
  id: string
  variante: string
  // Uno por atributo, en el mismo orden.
  valores: string[]
  sku: string
  precioVenta: string
  // false = sigue el precio del producto.
  precioPropio: boolean
  codigosBarras: string[]
}

export const buscarProducto = async (id: string) =>
  (await api.get<ProductoEditable>(`/productos/${id}`)).data

const CAMPO_RECHAZADO: Record<string, 'sku' | 'codigosBarras'> = {
  SKU_REPETIDO: 'sku',
  CODIGO_BARRAS_REPETIDO: 'codigosBarras',
  CODIGO_BARRAS_INVALIDO: 'codigosBarras',
}

// El campo que rechazó el backend: ya lo usa otro producto, o el código de barras está
// mal escrito. combinacion: la posición de la variante en el pedido, si es de una.
export function campoRechazado(error: unknown) {
  if (!isAxiosError<{ codigo?: string; combinacion?: number }>(error)) return undefined
  const { codigo = '', combinacion } = error.response?.data ?? {}
  const campo = CAMPO_RECHAZADO[codigo]
  return campo && { campo, combinacion }
}

// Si el backend rechazó un precio por debajo del costo (HU-02-11), en qué variantes. En
// un producto simple, ninguna.
export function precioBajoCosto(error: unknown) {
  if (!isAxiosError<{ codigo?: string; variantes?: string[] }>(error)) return undefined
  const { codigo, variantes = [] } = error.response?.data ?? {}
  return codigo === 'PRECIO_BAJO_COSTO' ? { variantes } : undefined
}

// El stock menos lo reservado (HU-02-42), sin los errores de redondeo de 0,3 - 0,1.
export const loQueQueda = (stock: string, reservado: string | null = '0') =>
  Number((Number(stock) - Number(reservado ?? 0)).toFixed(3))

export type VarianteListada = {
  id: string
  variante: string
  sku: string
  precioVenta: string
  activo: boolean
  stock: string | null
  // Lo apartado para clientes (HU-02-42), dentro de ese stock.
  reservado: string | null
  // En esa sucursal (HU-02-43). null = sin cargar, o se ven varias juntas.
  ubicacion: string | null
  // La encontraron los filtros a ella, no al producto entero.
  encontrada: boolean
}

export type ProductoListado = {
  id: string
  nombre: string
  sku: string
  unidadMedida: UnidadMedida
  imagen: string | null
  activo: boolean
  categoria: CategoriaDeProducto | null
  marca: MarcaDeProducto | null
  // Con variantes, de la más barata a la más cara.
  precio: { desde: string; hasta: string }
  // El de la sucursal elegida, o la suma. null = sin permiso o sin sucursales.
  stock: string | null
  // Lo apartado para clientes (HU-02-42), dentro de ese stock.
  reservado: string | null
  // Con variantes, la tiene cada una.
  ubicacion: string | null
  variantes: VarianteListada[]
}

export type ListaProductos = {
  productos: ProductoListado[]
  total: number
  pagina: number
  paginas: number
  // false = todavía no se cargó ninguno.
  hayProductos: boolean
}

// Los valores que acepta el backend (listar-productos.dto.ts). El primero es el que
// rige si no se elige otro.
const OPCIONES = {
  estado: ['activos', 'inactivos', 'todos'],
  stock: ['', 'con', 'sin', 'bajo', 'critico'],
  orden: ['nombre', 'precio', 'stock', 'ubicacion'],
  direccion: ['asc', 'desc'],
} as const

type Opcion<C extends keyof typeof OPCIONES> = (typeof OPCIONES)[C][number]

export type FiltrosProductos = {
  buscar: string
  // El id. Una principal incluye sus subcategorías.
  categoria: string
  // El id.
  marca: string
  estado: Opcion<'estado'>
  stock: Opcion<'stock'>
  orden: Opcion<'orden'>
  direccion: Opcion<'direccion'>
  pagina: number
}

export const leerId = (params: URLSearchParams, campo: string) =>
  /^[\da-f-]{36}$/i.exec(params.get(campo) ?? '')?.[0] ?? ''

// Los que también tiene el inventario. Lo que no es válido se ignora.
export function leerFiltrosComunes(params: URLSearchParams) {
  const pagina = Number(params.get('pagina'))
  return {
    buscar: (params.get('buscar') ?? '').trim().slice(0, 100),
    categoria: leerId(params, 'categoria'),
    pagina: Number.isInteger(pagina) && pagina > 0 && pagina <= 1_000_000 ? pagina : 1,
  }
}

// Los filtros van en la dirección: se mantienen al recargar y al volver.
export function leerFiltros(params: URLSearchParams, verStock: boolean): FiltrosProductos {
  const opcion = <C extends keyof typeof OPCIONES>(campo: C) => {
    const opciones: readonly Opcion<C>[] = OPCIONES[campo]
    return opciones.find((o) => o === params.get(campo)) ?? opciones[0]
  }
  const orden = opcion('orden')
  return {
    ...leerFiltrosComunes(params),
    marca: leerId(params, 'marca'),
    estado: opcion('estado'),
    stock: verStock ? opcion('stock') : '',
    orden: (orden === 'stock' || orden === 'ubicacion') && !verStock ? 'nombre' : orden,
    direccion: opcion('direccion'),
  }
}

// Solo lo que se aparta de lo habitual, para que la dirección quede corta.
export function aDireccion({ buscar, categoria, marca, pagina, ...opciones }: FiltrosProductos) {
  const params = new URLSearchParams()
  if (buscar) params.set('buscar', buscar)
  if (categoria) params.set('categoria', categoria)
  if (marca) params.set('marca', marca)
  for (const campo of Object.keys(OPCIONES) as (keyof typeof OPCIONES)[]) {
    if (opciones[campo] !== OPCIONES[campo][0]) params.set(campo, opciones[campo])
  }
  if (pagina > 1) params.set('pagina', String(pagina))
  return params
}

// Listado del catálogo (HU-02-02).
export const useProductos = (filtros: FiltrosProductos, habilitado: boolean) =>
  useQuery({
    queryKey: ['productos', filtros],
    queryFn: async () => (await api.get<ListaProductos>('/productos', { params: filtros })).data,
    enabled: habilitado,
    // Mientras llega lo nuevo queda lo anterior, sin parpadeos.
    placeholderData: keepPreviousData,
  })

export type FormatoExportacion = 'xlsx' | 'csv'

// Todos los que coinciden con los filtros, no solo la página que se ve (HU-02-16).
export const useExportarProductos = () =>
  useMutation({
    mutationFn: ({ formato, filtros }: { formato: FormatoExportacion; filtros: FiltrosProductos }) =>
      descargar('/productos/exportacion', `productos.${formato}`, { ...filtros, formato }),
  })

// Lo que queda de un producto, para advertirlo antes de desactivarlo (HU-02-05).
export type StockRestante = {
  // Solo donde hay algo. Con variantes, viene también el de cada una.
  sucursales: {
    id: string
    nombre: string
    cantidad: string
    variantes: { id: string; variante: string; cantidad: string }[]
  }[]
  // Hay más en sucursales que este usuario no puede ver.
  enOtras: boolean
}

export type EstadoCambiado = { id: string; nombre: string; activo: boolean }

// Baja y reactivación (HU-02-05). El backend rechaza la baja de uno con stock si no se
// indica que ya se vio cuánto queda.
export function useCambiarEstado(onCambiado: (producto: EstadoCambiado) => void) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({
      id,
      ...estado
    }: {
      id: string
      activo: boolean
      aunqueTengaStock?: boolean
    }) => (await api.patch<EstadoCambiado>(`/productos/${id}/estado`, estado)).data,
    // También si falla: pudo cambiar el stock o el producto mientras tanto.
    onSettled: async (cambiado) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['productos'] }),
        queryClient.invalidateQueries({ queryKey: ['stock'] }),
      ])
      // Se confirma con el listado ya actualizado.
      if (cambiado) onCambiado(cambiado)
    },
  })
}

export type CambioEstado = ReturnType<typeof useCambiarEstado>

// Lo que deja la edición para confirmar en el listado o en el detalle.
export type EstadoListado = { guardado?: string } | null

// Para volver al listado como estaba. Quien enlaza desde ahí pasa
// state={{ listado: location.search }}.
export function useRutaListado() {
  const { state } = useLocation() as { state: { listado?: string } | null }
  return `/productos${state?.listado ?? ''}`
}

// Adónde se vuelve después de editar: al detalle, si se abrió desde ahí
// (state={{ listado, desdeDetalle: true }}), o al listado.
export function useVueltaDeEdicion(id: string) {
  const { state } = useLocation() as {
    state: { listado?: string; desdeDetalle?: boolean } | null
  }
  const listado = useRutaListado()
  return state?.desdeDetalle
    ? { ruta: `/productos/${id}`, titulo: 'Volver al producto', state: { listado: state.listado } }
    : { ruta: listado, titulo: 'Productos', state: {} }
}
