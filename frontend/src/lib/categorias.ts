import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'
import { api } from '@/lib/api'

// Lo que se carga de una categoría (HU-02-06). Dos niveles como máximo.
export const categoriaSchema = z.object({
  nombre: z
    .string()
    .trim()
    .min(1, 'Ingresá el nombre de la categoría')
    .max(60, 'El nombre no puede superar los 60 caracteres'),
  // "" = es una categoría principal.
  categoriaPadreId: z.string(),
})

export type CategoriaForm = z.infer<typeof categoriaSchema>

export type Subcategoria = {
  id: string
  nombre: string
  // Los que están directamente en ella, activos e inactivos.
  productos: number
}

export type Categoria = Subcategoria & { subcategorias: Subcategoria[] }

export const useCategorias = (habilitado = true) =>
  useQuery({
    queryKey: ['categorias'],
    queryFn: async () => (await api.get<Categoria[]>('/categorias')).data,
    enabled: habilitado,
  })

// La categoría de un producto, como llega en el listado.
export type CategoriaDeProducto = { nombre: string; categoriaPadre: { nombre: string } | null }

// "Ropa › Remeras"; una principal, solo con su nombre.
export const nombreCompleto = ({ nombre, categoriaPadre }: CategoriaDeProducto) =>
  categoriaPadre ? `${categoriaPadre.nombre} › ${nombre}` : nombre

// Para elegir una en un select: cada principal, seguida de sus subcategorías.
export const opcionesDe = (categorias: Categoria[] = []) =>
  categorias.flatMap((categoria) => [
    { id: categoria.id, texto: categoria.nombre },
    ...categoria.subcategorias.map((sub) => ({
      id: sub.id,
      texto: nombreCompleto({ nombre: sub.nombre, categoriaPadre: categoria }),
    })),
  ])
