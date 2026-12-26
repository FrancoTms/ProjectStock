import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { descargarConDatos } from '@/lib/descargas'
import { aTextoCantidad, leerCantidad, leerId } from '@/lib/productos'
import type { AlertaDeStock, ProductoEnStock } from '@/lib/stock'

// Sugerencia de reposición (HU-02-38): qué comprar y cuánto.

type Grupo = { id: string; nombre: string }

// Un producto en una sucursal.
export type Renglon = Pick<
  ProductoEnStock,
  'cantidad' | 'minimo' | 'maximo' | 'nivel' | 'porLlegar'
> & {
  productoId: string
  // Para dónde es.
  sucursalId: string
  sucursal: string
  // El id es el que se abre: en una variante, el del producto que la agrupa.
  producto: AlertaDeStock['producto']
  // null = no tiene.
  categoria: Grupo | null
  marca: Grupo | null
  // Todo lo que falta, incluido lo que se puede traer de otra sucursal.
  sugerida: string
  traer: { sucursalId: string; sucursal: string; cantidad: string }[]
}

type Reposicion = {
  productos: Renglon[]
  // Si son más que los de la lista, quedaron afuera los menos urgentes.
  total: number
  // Los que no hay que pedir, porque alcanza con lo que está en camino.
  cubiertos: number
  // Sin stock y sin mínimo ni máximo: no se sabe cuánto pedir.
  sinLimites: number
}

// Cómo se agrupa la lista. Por proveedor se suma con las compras (MOD-03).
export const GRUPOS = {
  categoria: { nombre: 'Categoría', ninguno: 'Sin categoría' },
  marca: { nombre: 'Marca', ninguno: 'Sin marca' },
  sucursal: { nombre: 'Sucursal', ninguno: '' },
} as const

export type Agrupar = keyof typeof GRUPOS

// Los ids. Vacío = sin filtrar.
export type FiltrosReposicion = { categoria: string; marca: string }

export type Vista = FiltrosReposicion & { agrupar: Agrupar | '' }

// Van en la dirección. Lo que no es válido se ignora.
export const leerVistaReposicion = (params: URLSearchParams): Vista => ({
  categoria: leerId(params, 'categoria'),
  marca: leerId(params, 'marca'),
  agrupar:
    (Object.keys(GRUPOS) as Agrupar[]).find((grupo) => grupo === params.get('agrupar')) ?? '',
})

export const aDireccionReposicion = (vista: Vista) =>
  new URLSearchParams(Object.entries(vista).filter(([, valor]) => valor))

export const useReposicion = (filtros: FiltrosReposicion) =>
  useQuery({
    queryKey: ['stock', 'reposicion', filtros],
    queryFn: async () =>
      (await api.get<Reposicion>('/stock/reposicion', { params: filtros })).data,
    placeholderData: keepPreviousData,
  })

export const claveDe = ({ productoId, sucursalId }: Pick<Renglon, 'productoId' | 'sucursalId'>) =>
  `${productoId} ${sucursalId}`

// Lo que se cambió de un renglón. Sin cambios, va lo sugerido.
export type Cambio = {
  // La cantidad como se escribió.
  texto?: string
  // Comprar todo, sin traer nada de otra sucursal.
  sinTraer?: boolean
  quitado?: boolean
}

// Cuánto comprar: lo que se escribió o lo que falta, menos lo que se trae.
export function calcularRenglon(renglon: Renglon, { texto: escrito, sinTraer }: Cambio = {}) {
  const traer = sinTraer ? [] : renglon.traer
  const falta = traer.reduce((resto, t) => resto - Number(t.cantidad), Number(renglon.sugerida))
  // Sin los errores de redondeo de 0,3 - 0,1.
  const texto = escrito ?? aTextoCantidad(falta.toFixed(3))
  const comprar = leerCantidad(texto)
  let error: string | undefined
  if (comprar === null) error = 'Ingresá un número, con hasta 3 decimales'
  else if (renglon.producto.unidadMedida === 'UNIDAD' && !Number.isInteger(comprar)) {
    error = 'Va por unidad: tiene que ser un número entero'
  }
  return { renglon, traer, texto, comprar, error }
}

export type RenglonCalculado = ReturnType<typeof calcularRenglon>

// En orden alfabético, con los que no tienen al final. Dentro de cada grupo se mantiene la
// urgencia. Sin agrupar, uno solo y sin título.
export function agruparRenglones(renglones: RenglonCalculado[], agrupar: Agrupar | '') {
  if (!agrupar) return [{ id: '', titulo: '', renglones }]
  const grupos = new Map<string, { id: string; titulo: string; renglones: RenglonCalculado[] }>()
  for (const calculado of renglones) {
    const { sucursalId, sucursal, ...renglon } = calculado.renglon
    const grupo =
      agrupar === 'sucursal' ? { id: sucursalId, nombre: sucursal } : renglon[agrupar]
    const id = grupo?.id ?? ''
    const suyos = grupos.get(id)
    if (suyos) suyos.renglones.push(calculado)
    else {
      grupos.set(id, {
        id,
        titulo: grupo?.nombre ?? GRUPOS[agrupar].ninguno,
        renglones: [calculado],
      })
    }
  }
  return [...grupos.values()].sort(
    (a, b) => Number(!a.id) - Number(!b.id) || a.titulo.localeCompare(b.titulo, 'es'),
  )
}

// La lista como quedó en la pantalla, en el mismo orden.
export const useExportarReposicion = () =>
  useMutation({
    mutationFn: (renglones: RenglonCalculado[]) =>
      descargarConDatos('/stock/reposicion/excel', 'reposicion.xlsx', {
        productos: renglones.map(({ renglon, comprar, traer }) => ({
          productoId: renglon.productoId,
          sucursalId: renglon.sucursalId,
          comprar,
          traer: traer.map(({ sucursalId, cantidad }) => ({
            sucursalId,
            cantidad: Number(cantidad),
          })),
        })),
      }),
  })
