import { useQuery } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { api } from '@/lib/api'

// Los mismos límites que el backend (HU-02-10).
export const TIPOS_IMAGEN = ['image/jpeg', 'image/png', 'image/webp']
const IMAGEN_MAXIMA = 5 * 1024 * 1024

// Lo que se puede avisar antes de subirla. null = está bien.
export function errorDeImagen({ type, size }: File) {
  if (!TIPOS_IMAGEN.includes(type)) return 'La imagen tiene que ser JPG, PNG o WebP'
  return size > IMAGEN_MAXIMA ? 'La imagen no puede pesar más de 5 MB' : null
}

export const comoDataUrl = (imagen: Blob) =>
  new Promise<string>((resolver, rechazar) => {
    const lector = new FileReader()
    lector.onload = () => resolver(lector.result as string)
    lector.onerror = () => rechazar(lector.error)
    lector.readAsDataURL(imagen)
  })

export type TamanoImagen = 'miniatura' | 'grande'

// La imagen de un producto. Como el logo, pide la sesión: no alcanza con un <img
// src="/api/...">. imagen cambia cada vez que se reemplaza; null = no tiene.
export const useImagenProducto = (id: string, imagen: string | null, tamano: TamanoImagen) =>
  useQuery({
    queryKey: ['imagen', id, imagen, tamano],
    queryFn: async () => {
      try {
        const res = await api.get<Blob>(`/productos/${id}/imagen`, {
          params: { tamano },
          responseType: 'blob',
        })
        return await comoDataUrl(res.data)
      } catch (error) {
        // La quitaron mientras tanto.
        if (isAxiosError(error) && error.response?.status === 404) return null
        throw error
      }
    },
    enabled: imagen !== null,
    staleTime: Infinity,
  })

export async function subirImagen(id: string, archivo: File) {
  const datos = new FormData()
  datos.append('imagen', archivo)
  return (await api.put<{ imagen: string }>(`/productos/${id}/imagen`, datos)).data.imagen
}

// La de un producto, como archivo: para subirla también a su duplicado (HU-02-14).
export async function bajarImagen(id: string) {
  const { data } = await api.get<Blob>(`/productos/${id}/imagen`, {
    params: { tamano: 'grande' },
    responseType: 'blob',
  })
  return new File([data], 'imagen.webp', { type: 'image/webp' })
}
