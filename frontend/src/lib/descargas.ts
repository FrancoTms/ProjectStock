import { isAxiosError } from 'axios'
import { api } from '@/lib/api'

export function guardarArchivo(contenido: Blob, nombre: string) {
  const url = URL.createObjectURL(contenido)
  const enlace = document.createElement('a')
  enlace.href = url
  enlace.download = nombre
  enlace.click()
  // Algunos navegadores la leen recién después del clic.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

// Un archivo que arma el backend. Pide la sesión: no alcanza con un enlace.
export async function descargar(ruta: string, nombre: string, params?: object) {
  try {
    const { data } = await api.get<Blob>(ruta, { params, responseType: 'blob' })
    guardarArchivo(data, nombre)
  } catch (error) {
    // El mensaje también llega como archivo: se lee para poder mostrarlo.
    if (isAxiosError(error) && error.response?.data instanceof Blob) {
      error.response.data = await error.response.data
        .text()
        .then(JSON.parse)
        .catch(() => undefined)
    }
    throw error
  }
}
