import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'

// Los mismos límites que el backend (buscar.dto.ts).
export const MINIMO_BUSQUEDA = 2
export const MAXIMO_BUSQUEDA = 100

type Encontrados<T> = { resultados: T[]; hayMas: boolean }

type ProductoEncontrado = {
  id: string
  nombre: string
  sku: string
  imagen: string | null
  // Si se encontró una sola de sus variantes, cuál.
  variante: string | null
}

// Lo que el usuario no puede ver no viene.
export type ResultadosBusqueda = {
  productos?: Encontrados<ProductoEncontrado>
}

// Permisos con los que se busca algo: sin ninguno, el buscador no se muestra. Al sumar
// un tipo, agregá el suyo.
export const PERMISOS_BUSCADOR = ['productos.ver']

// Buscador global (HU-01-28). La clave empieza con "productos" para que se actualice al
// cambiar alguno.
export const useBusquedaGlobal = (buscar: string) =>
  useQuery({
    queryKey: ['productos', 'buscador', buscar],
    queryFn: async ({ signal }) =>
      (await api.get<ResultadosBusqueda>('/buscador', { params: { buscar }, signal })).data,
    enabled: buscar.length >= MINIMO_BUSQUEDA,
    // Mientras llega lo nuevo queda lo anterior, sin parpadeos.
    placeholderData: keepPreviousData,
  })
