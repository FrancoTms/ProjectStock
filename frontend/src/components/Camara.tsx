import { Camera, CameraOff } from 'lucide-react'
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  abrirCamara,
  avisarLectura,
  crearFiltro,
  mensajeDeCamara,
  prepararLector,
  recortar,
} from '@/lib/camara'

// Lo que se ve y la lectura, mientras la cámara está abierta.
function Visor({
  pausada,
  ayuda,
  onLeido,
  onError,
  onCerrar,
}: {
  pausada: boolean
  ayuda: string
  onLeido: (codigo: string) => void
  onError: (error: unknown) => void
  onCerrar: () => void
}) {
  const marco = useRef<HTMLDivElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const zona = useRef<HTMLDivElement>(null)
  const [lista, setLista] = useState(false)
  const [leido, setLeido] = useState<string | null>(null)

  const estaPausada = useEffectEvent(() => pausada)
  const cerrar = useEffectEvent(onCerrar)
  const fallar = useEffectEvent(onError)
  const leer = useEffectEvent((codigo: string) => {
    setLeido(codigo)
    onLeido(codigo)
  })

  useEffect(() => {
    let cerrada = false
    let camara: MediaStream | undefined
    let espera: ReturnType<typeof setTimeout> | undefined
    const audio = new AudioContext()
    marco.current?.scrollIntoView({ block: 'nearest' })

    const empezar = async () => {
      const [abierta, lector] = await Promise.allSettled([abrirCamara(), prepararLector()])
      if (abierta.status === 'fulfilled') camara = abierta.value
      // Se cerró mientras se pedía el permiso: que no quede prendida.
      if (cerrada) return apagar()
      if (abierta.status === 'rejected') throw abierta.reason
      if (lector.status === 'rejected') throw lector.reason

      const visor = video.current
      const lienzo = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
      if (!visor || !lienzo) return
      // Se desconectó o le sacaron el permiso.
      abierta.value.getVideoTracks()[0]?.addEventListener('ended', () => cerrar())
      visor.srcObject = abierta.value
      await visor.play()
      if (cerrada) return
      setLista(true)

      const cuenta = crearFiltro()
      const mirar = async () => {
        if (zona.current && visor.videoWidth) {
          const { x, y, ancho, alto } = recortar(visor, zona.current)
          lienzo.canvas.width = ancho
          lienzo.canvas.height = alto
          lienzo.drawImage(visor, x, y, ancho, alto, 0, 0, ancho, alto)
          const codigo = await lector.value(lienzo.getImageData(0, 0, ancho, alto))
          if (cerrada) return
          // En pausa también se mira: lo que quedó adelante mientras se guardaba no se suma
          // a la lista que sigue.
          if (codigo !== null && cuenta(codigo, performance.now()) && !estaPausada()) {
            avisarLectura(audio)
            leer(codigo)
          }
        }
        if (!cerrada) espera = setTimeout(seguir, 80)
      }
      const seguir = () => void mirar().catch(terminar)
      seguir()
    }
    const apagar = () => camara?.getTracks().forEach((pista) => pista.stop())
    const terminar = (error: unknown) => {
      if (!cerrada) fallar(error)
    }
    void empezar().catch(terminar)

    // Al bloquear el celular o cambiar de aplicación, no queda prendida.
    const alOcultar = () => {
      if (document.hidden) cerrar()
    }
    document.addEventListener('visibilitychange', alOcultar)
    return () => {
      cerrada = true
      clearTimeout(espera)
      document.removeEventListener('visibilitychange', alOcultar)
      apagar()
      void audio.close()
    }
  }, [])

  return (
    <div ref={marco} className="grid max-w-md gap-2">
      <div className="relative aspect-4/3 overflow-hidden rounded-lg bg-black">
        <video
          ref={video}
          className="size-full object-cover"
          aria-label="Lo que ve la cámara"
          muted
          playsInline
        />
        {/* Solo se lee lo que está adentro: así no se mezclan los códigos de al lado. */}
        <div
          ref={zona}
          className="absolute inset-x-[6%] inset-y-1/4 rounded-lg border-2 border-white/90 shadow-[0_0_0_999px_rgb(0_0_0/0.4)]"
        />
        {!lista && (
          <p
            role="status"
            className="absolute inset-x-0 top-1/2 -translate-y-1/2 text-center text-sm text-white"
          >
            Abriendo la cámara…
          </p>
        )}
        {leido && (
          <p className="absolute inset-x-2 bottom-2 truncate rounded-md bg-black/70 px-2 py-1 text-center text-sm text-white">
            Leído: {leido}
          </p>
        )}
      </div>
      <p className="text-sm text-muted-foreground">{ayuda}</p>
    </div>
  )
}

// El campo donde se escribe el código, con un botón para leerlo con la cámara del celular
// (HU-02-21). Si no se puede usar, queda el campo.
export function Camara({
  abierta,
  seguido = false,
  pausada = false,
  onAbrir,
  onLeido,
  children,
}: {
  abierta: boolean
  // Se leen varios sin cerrarla. Si no, se cierra con el primero.
  seguido?: boolean
  pausada?: boolean
  onAbrir: (abrir: boolean) => void
  onLeido: (codigo: string) => void
  children: ReactNode
}) {
  const [error, setError] = useState<string | null>(null)
  return (
    <>
      {abierta && (
        <Visor
          pausada={pausada}
          ayuda={
            seguido
              ? 'Poné el código dentro del recuadro. Para sumar otra unidad del mismo, alejá la cámara un momento y volvé a apuntar.'
              : 'Poné el código dentro del recuadro.'
          }
          onLeido={(codigo) => {
            if (!seguido) onAbrir(false)
            onLeido(codigo)
          }}
          onError={(motivo) => {
            setError(mensajeDeCamara(motivo))
            onAbrir(false)
          }}
          onCerrar={() => onAbrir(false)}
        />
      )}
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">{children}</div>
        <Button
          type="button"
          variant="outline"
          aria-expanded={abierta}
          aria-label={abierta ? 'Cerrar la cámara' : 'Escanear con la cámara'}
          onClick={() => {
            setError(null)
            onAbrir(!abierta)
          }}
        >
          {abierta ? <CameraOff aria-hidden /> : <Camera aria-hidden />}
          {abierta ? 'Cerrar' : 'Cámara'}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </>
  )
}
