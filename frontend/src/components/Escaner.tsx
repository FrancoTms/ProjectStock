import { ScanBarcode, X } from 'lucide-react'
import { type RefObject, useEffect, useEffectEvent, useState } from 'react'
import { Link } from 'react-router-dom'
import { Camara } from '@/components/Camara'
import { ConPermiso } from '@/components/ConPermiso'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { puedeSerCodigo, type Rechazado, rutaCrearConCodigo } from '@/lib/escaneo'

// El campo donde escribe el lector (HU-02-20), la cámara (HU-02-21) y los códigos que no se pudieron agregar.
// La lista la lleva useEscaneo().
export function Escaner({
  campo,
  guardando,
  rechazados,
  onEscanear,
  onDescartar,
}: {
  // Para volver acá después de tocar otra cosa.
  campo: RefObject<HTMLInputElement | null>
  // Lo que se escaneara mientras se guarda se perdería.
  guardando: boolean
  rechazados: Rechazado[]
  onEscanear: (codigo: string) => void
  onDescartar: (codigo: string) => void
}) {
  const [texto, setTexto] = useState('')
  const [conCamara, setConCamara] = useState(false)
  // Con la cámara abierta no: en el celular, el teclado la taparía.
  const enfocar = useEffectEvent(() => {
    if (!conCamara) campo.current?.focus()
  })
  // Al entrar y después de guardar queda listo para escanear.
  useEffect(() => {
    if (!guardando) enfocar()
  }, [guardando])

  return (
    <div className="grid gap-3">
      <form
        className="grid gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          const codigo = texto.trim()
          // Queda vacío para el que sigue, aunque este todavía se esté buscando.
          setTexto('')
          if (codigo) onEscanear(codigo)
        }}
      >
        <Label htmlFor="escaner">Escaneá los productos</Label>
        <Camara
          abierta={conCamara}
          seguido
          pausada={guardando}
          onAbrir={setConCamara}
          onLeido={onEscanear}
        >
          <ScanBarcode
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            id="escaner"
            ref={campo}
            className="pl-8"
            autoComplete="off"
            disabled={guardando}
            maxLength={100}
            placeholder="Código de barras o SKU, y Enter"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
          />
        </Camara>
      </form>
      {rechazados.length > 0 && (
        <ul role="alert" className="grid gap-2">
          {rechazados.map(({ codigo, mensaje, noExiste }) => (
            <li
              key={codigo}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-amber-50 p-3 text-sm text-amber-900"
            >
              <span className="min-w-48 flex-1 wrap-anywhere">{mensaje}.</span>
              {noExiste && puedeSerCodigo(codigo) && (
                <ConPermiso permisos={['productos.ver', 'productos.editar']}>
                  {/* En otra pestaña, para no perder la lista. */}
                  <Link
                    to={rutaCrearConCodigo(codigo)}
                    target="_blank"
                    className="font-medium underline"
                  >
                    Crear producto<span className="sr-only"> con el código {codigo}</span> (otra
                    pestaña)
                  </Link>
                </ConPermiso>
              )}
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={`Descartar el aviso del código ${codigo}`}
                onClick={() => {
                  onDescartar(codigo)
                  if (!conCamara) campo.current?.focus()
                }}
              >
                <X aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
