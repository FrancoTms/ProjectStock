import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'
import { api } from '@/lib/api'

export const MAXIMO_MARCA = 60

// Para cambiarle el nombre (HU-02-07). Se crean al guardar un producto.
export const marcaSchema = z.object({
  nombre: z
    .string()
    .trim()
    .min(1, 'Ingresá el nombre de la marca')
    .max(MAXIMO_MARCA, `El nombre no puede superar los ${MAXIMO_MARCA} caracteres`),
})

export type MarcaForm = z.infer<typeof marcaSchema>

// La marca de un producto, como llega en el listado.
export type MarcaDeProducto = { id: string; nombre: string }

export type Marca = MarcaDeProducto & {
  // Activos e inactivos.
  productos: number
}

export const useMarcas = () =>
  useQuery({
    queryKey: ['marcas'],
    queryFn: async () => (await api.get<Marca[]>('/marcas')).data,
  })

// Como compara el backend: sin distinguir mayúsculas, tildes ni espacios de más.
const comparable = (nombre: string) =>
  nombre
    .trim()
    .replace(/\s+/g, ' ')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()

export const buscarMarca = (marcas: Marca[], nombre: string) =>
  marcas.find((marca) => comparable(marca.nombre) === comparable(nombre))
