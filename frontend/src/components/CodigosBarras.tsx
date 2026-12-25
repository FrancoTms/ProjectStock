import { X } from 'lucide-react'
import { type ComponentProps, type KeyboardEvent, useState } from 'react'
import { MensajeCampo } from '@/components/AvisosFormulario'
import { Input } from '@/components/ui/input'
import { type CodigosEditados, errorDeCodigos, sumarCodigo } from '@/lib/codigos-barras'

type Props = Omit<ComponentProps<typeof Input>, 'value' | 'onChange'> & {
  codigos: CodigosEditados
  error?: string
  ayuda?: string
  // De qué producto o variante son, para los lectores de pantalla.
  de?: string
  onCambiar: (codigos: CodigosEditados) => void
  // Después de sumar uno con Enter, o con Enter en el campo vacío.
  onListo?: (e: KeyboardEvent<HTMLInputElement>) => void
}

// Uno o más códigos de barras (HU-02-19). El lector termina con Enter: suma el código y
// deja el campo listo para el que sigue, sin guardar el producto.
export function CodigosBarras({
  codigos,
  error,
  ayuda,
  de,
  onCambiar,
  onListo,
  ...props
}: Props) {
  const [errorAlSumar, setErrorAlSumar] = useState<string>()
  const mensaje = errorAlSumar ?? error
  const cambiar = (nuevos: CodigosEditados) => {
    setErrorAlSumar(undefined)
    onCambiar(nuevos)
  }

  return (
    <>
      <Input
        autoComplete="off"
        {...props}
        value={codigos.texto}
        aria-invalid={!!mensaje}
        onChange={(e) => cambiar({ ...codigos, texto: e.target.value })}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return
          e.preventDefault()
          const problema = errorDeCodigos(codigos)
          if (problema) {
            setErrorAlSumar(problema)
            // Lo que se escanee ahora lo reemplaza.
            e.currentTarget.select()
            return
          }
          if (codigos.texto) cambiar(sumarCodigo(codigos))
          onListo?.(e)
        }}
      />
      <MensajeCampo error={mensaje} ayuda={ayuda} />
      {codigos.lista.length > 0 && (
        <ul
          className="flex flex-wrap gap-1.5"
          aria-label={`Códigos de barras cargados${de ? ` de ${de}` : ''}`}
        >
          {codigos.lista.map((codigo) => (
            <li
              key={codigo}
              className="flex min-w-0 items-center gap-1 rounded-md bg-muted py-0.5 pr-1 pl-2 text-sm"
            >
              <span className="min-w-0 wrap-anywhere">{codigo}</span>
              <button
                type="button"
                className="rounded-sm p-0.5 text-muted-foreground hover:text-foreground"
                aria-label={`Quitar el código ${codigo}`}
                onClick={() =>
                  cambiar({ ...codigos, lista: codigos.lista.filter((c) => c !== codigo) })
                }
              >
                <X className="size-3.5" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
