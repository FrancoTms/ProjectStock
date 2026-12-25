import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Package } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { MensajeCampo } from '@/components/AvisosFormulario'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import {
  comoDataUrl,
  errorDeImagen,
  subirImagen,
  type TamanoImagen,
  TIPOS_IMAGEN,
  useImagenProducto,
} from '@/lib/imagenes'
import { mensajeDeError } from '@/lib/permisos'

// className: el tamaño. Sin imagen, un ícono genérico.
function Marco({
  src,
  alt = '',
  className,
}: {
  src: string | null | undefined
  alt?: string
  className: string
}) {
  return (
    <div
      className={`grid shrink-0 place-items-center overflow-hidden rounded-lg text-muted-foreground ${src ? 'border bg-white' : 'bg-muted'} ${className}`}
    >
      {src ? (
        <img src={src} alt={alt} className="size-full min-h-0 object-contain" />
      ) : (
        <Package className="size-1/2" aria-hidden />
      )}
    </div>
  )
}

// La imagen de un producto (HU-02-10). alt solo donde el nombre no está al lado.
export function ImagenProducto({
  producto: { id, imagen },
  tamano,
  ...props
}: {
  producto: { id: string; imagen: string | null }
  tamano: TamanoImagen
  alt?: string
  className: string
}) {
  const { data } = useImagenProducto(id, imagen, tamano)
  return <Marco src={imagen && data} {...props} />
}

function Elegir({
  src,
  ayuda,
  error,
  subiendo = false,
  ocupado = false,
  onElegir,
  onQuitar,
}: {
  src: string | null | undefined
  ayuda: string
  error: string | null
  subiendo?: boolean
  ocupado?: boolean
  onElegir: (archivo: File) => void
  // Sin definir, no hay nada para quitar.
  onQuitar?: () => void
}) {
  const entrada = useRef<HTMLInputElement>(null)
  return (
    <div role="group" aria-label="Imagen" className="flex flex-wrap items-center gap-4">
      <Marco src={src} alt="Imagen del producto" className="size-24" />
      <div className="grid min-w-48 flex-1 gap-2">
        <div className="flex flex-wrap gap-2">
          <input
            ref={entrada}
            type="file"
            accept={TIPOS_IMAGEN.join(',')}
            className="hidden"
            aria-label="Archivo de la imagen"
            onChange={(e) => {
              const archivo = e.target.files?.[0]
              // Para poder elegir otra vez el mismo.
              e.target.value = ''
              if (archivo) onElegir(archivo)
            }}
          />
          <Button
            type="button"
            variant="outline"
            disabled={ocupado}
            onClick={() => entrada.current?.click()}
          >
            {subiendo ? 'Subiendo…' : onQuitar ? 'Cambiar imagen' : 'Agregar imagen'}
          </Button>
          {onQuitar && (
            <Button type="button" variant="ghost" disabled={ocupado} onClick={onQuitar}>
              Quitar
            </Button>
          )}
        </div>
        <div role={error ? 'alert' : undefined}>
          <MensajeCampo error={error ?? undefined} ayuda={ayuda} />
        </div>
      </div>
    </div>
  )
}

const FORMATOS = 'JPG, PNG o WebP de hasta 5 MB.'

// En el alta: se sube recién al crear el producto.
export function ImagenNueva({
  archivo,
  onCambiar,
}: {
  archivo: File | null
  onCambiar: (archivo: File | null) => void
}) {
  const [vista, setVista] = useState<{ archivo: File; src: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let vigente = true
    if (archivo) {
      comoDataUrl(archivo).then(
        (src) => vigente && setVista({ archivo, src }),
        // Sin vista previa se puede subir igual: la controla el backend.
        () => undefined,
      )
    }
    return () => {
      vigente = false
    }
  }, [archivo])

  return (
    <Elegir
      src={archivo && vista?.archivo === archivo ? vista.src : null}
      ayuda={FORMATOS}
      error={error}
      onElegir={(elegido) => {
        const problema = errorDeImagen(elegido)
        setError(problema)
        if (!problema) onCambiar(elegido)
      }}
      onQuitar={
        archivo
          ? () => {
              setError(null)
              onCambiar(null)
            }
          : undefined
      }
    />
  )
}

// En la edición: se guarda en el momento, aparte del formulario.
export function EditarImagen({ producto }: { producto: { id: string; imagen: string | null } }) {
  const queryClient = useQueryClient()
  const { id } = producto
  const [imagen, setImagen] = useState(producto.imagen)
  const [error, setError] = useState<string | null>(null)
  const { data } = useImagenProducto(id, imagen, 'grande')

  const cambiar = useMutation({
    // null = quitarla.
    mutationFn: async (archivo: File | null) => {
      if (archivo) return subirImagen(id, archivo)
      await api.delete(`/productos/${id}/imagen`)
      return null
    },
    onSuccess: (nueva) => {
      setError(null)
      setImagen(nueva)
      void queryClient.invalidateQueries({ queryKey: ['productos'] })
      void queryClient.invalidateQueries({ queryKey: ['stock', 'detalle', id] })
    },
    onError: (e) =>
      setError(mensajeDeError(e, 'No pudimos guardar la imagen. Probá de nuevo en unos minutos.')),
  })

  return (
    <Elegir
      src={imagen && data}
      ayuda={`${FORMATOS} Se guarda en el momento.`}
      error={error}
      subiendo={cambiar.isPending && !!cambiar.variables}
      ocupado={cambiar.isPending}
      onElegir={(archivo) => {
        const problema = errorDeImagen(archivo)
        setError(problema)
        if (!problema) cambiar.mutate(archivo)
      }}
      onQuitar={imagen ? () => cambiar.mutate(null) : undefined}
    />
  )
}
