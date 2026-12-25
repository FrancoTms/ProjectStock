import { useMutation, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { api } from '@/lib/api'
import { descargar, guardarArchivo } from '@/lib/descargas'
import type { UnidadMedida } from '@/lib/productos'

// Importación de productos desde Excel o CSV (HU-02-15).

// El mismo límite que el backend.
const ARCHIVO_MAXIMO = 5 * 1024 * 1024

export type OpcionesImportacion = {
  // Qué se hace con los que ya están, por su SKU o por un código de barras.
  existentes: 'actualizar' | 'omitir'
  // Dónde se carga el stock inicial. Vacío = no se carga.
  sucursalId: string
}

// Lo que se haría con cada fila. igual = ya existe y no hay nada que cambiarle.
export const ACCIONES_FILA = {
  rechazar: { nombre: 'Con errores', estilo: 'bg-red-50 text-red-800' },
  crear: { nombre: 'Nuevo', estilo: 'bg-green-50 text-green-800' },
  actualizar: { nombre: 'Se actualiza', estilo: 'bg-blue-50 text-blue-800' },
  igual: { nombre: 'Sin cambios', estilo: 'bg-muted text-muted-foreground' },
  omitir: { nombre: 'Se omite', estilo: 'bg-muted text-muted-foreground' },
} as const

export type AccionFila = keyof typeof ACCIONES_FILA

export type FilaRevisada = {
  // La que se ve en Excel.
  numero: number
  accion: AccionFila
  nombre: string | null
  sku: string | null
  cambios: { campo: string; antes: string | null; despues: string | null }[]
  errores: string[]
  // No frenan la fila.
  advertencias: string[]
  stock: number | null
  unidadMedida: UnidadMedida | null
}

export type ResultadoImportacion = {
  resumen: Record<AccionFila | 'conStock' | 'conAdvertencias', number>
  // La del stock inicial; null = no se carga.
  sucursal: string | null
  // Un .xlsx en base64; null = no hay ninguna.
  rechazadas: string | null
}

export type Revision = ResultadoImportacion & {
  // Va al confirmar: el backend controla que se importe lo que se vio.
  huella: string
  avisos: string[]
  categoriasNuevas: string[]
  marcasNuevas: string[]
  filas: FilaRevisada[]
}

// Lo que se puede avisar antes de subirlo. null = está bien.
export function errorDeArchivo({ name, size }: File) {
  if (!/\.(xlsx|csv)$/i.test(name)) return 'El archivo tiene que ser .xlsx o .csv'
  return size > ARCHIVO_MAXIMO ? 'El archivo no puede pesar más de 5 MB' : null
}

// Lo pasa a memoria: si después lo cambian en Excel, se confirma el que se revisó.
export const copiar = async (archivo: File) =>
  new File([await archivo.arrayBuffer()], archivo.name)

function aFormulario(archivo: File, opciones: OpcionesImportacion) {
  const datos = new FormData()
  datos.append('existentes', opciones.existentes)
  datos.append('sucursalId', opciones.sucursalId)
  datos.append('archivo', archivo)
  return datos
}

type Pedido = { archivo: File; opciones: OpcionesImportacion }

export const useRevisarImportacion = () =>
  useMutation({
    mutationFn: async ({ archivo, opciones }: Pedido) =>
      (
        await api.post<Revision>(
          '/productos/importacion/revision',
          aFormulario(archivo, opciones),
        )
      ).data,
  })

export function useImportar() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ archivo, opciones, huella }: Pedido & { huella: string }) => {
      const datos = aFormulario(archivo, opciones)
      datos.append('huella', huella)
      return (await api.post<ResultadoImportacion>('/productos/importacion', datos)).data
    },
    onSuccess: () => {
      for (const clave of ['productos', 'stock', 'categorias', 'marcas', 'empresa', 'avisos']) {
        void queryClient.invalidateQueries({ queryKey: [clave] })
      }
    },
  })
}

// Otra persona cambió algún producto después de la revisión: no se importó nada.
export const cambioDesdeLaRevision = (error: unknown) =>
  isAxiosError<{ codigo?: string }>(error) &&
  error.response?.data?.codigo === 'IMPORTACION_CAMBIO'

export const useBajarPlantilla = () =>
  useMutation({
    mutationFn: () => descargar('/productos/importacion/plantilla', 'plantilla-productos.xlsx'),
  })

export function guardarRechazadas(base64: string) {
  const bytes = Uint8Array.from(atob(base64), (letra) => letra.charCodeAt(0))
  guardarArchivo(new Blob([bytes]), 'productos-rechazados.xlsx')
}
