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
export const descargar = (ruta: string, nombre: string, params?: object) =>
  guardarRespuesta(() => api.get<Blob>(ruta, { params, responseType: 'blob' }), nombre)

// Cuando lo que hay que mandar no entra en la dirección.
export const descargarConDatos = (ruta: string, nombre: string, datos: object) =>
  guardarRespuesta(() => api.post<Blob>(ruta, datos, { responseType: 'blob' }), nombre)

async function guardarRespuesta(pedir: () => Promise<{ data: Blob }>, nombre: string) {
  try {
    guardarArchivo((await pedir()).data, nombre)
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
