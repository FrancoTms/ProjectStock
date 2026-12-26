import wasm from 'zxing-wasm/reader/zxing_reader.wasm?url'

// Lectura de códigos de barras con la cámara (HU-02-21). Se leen acá y no con
// BarcodeDetector, que Safari no tiene: así funciona igual en Android y en iPhone.

// Lo que tarda en volver a contar un código que no salió de la vista. Si se mueve la mano
// y un momento no se lee, no se suma dos veces.
const ESPERA_REPETIDO = 1500

class SinLector extends Error {}

// Solo existe con HTTPS (o en localhost).
export async function abrirCamara() {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Sin cámara')
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    // "ideal": sin cámara trasera usa la que haya.
    video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } },
  })
}

export function mensajeDeCamara(error: unknown) {
  const motivo = error instanceof Error ? error.name : ''
  if (motivo === 'NotAllowedError') {
    return 'No tenemos permiso para usar la cámara. Habilitala para este sitio en el navegador o escribí el código a mano.'
  }
  if (motivo === 'NotReadableError' || motivo === 'AbortError') {
    return 'No pudimos usar la cámara: puede que la esté usando otra aplicación. Cerrala y probá de nuevo, o escribí el código a mano.'
  }
  if (error instanceof SinLector) {
    return 'No pudimos cargar el lector de códigos. Revisá tu conexión y probá de nuevo, o escribí el código a mano.'
  }
  if (!window.isSecureContext) {
    return 'La cámara solo funciona si la dirección empieza con https. Escribí el código a mano.'
  }
  return 'No encontramos una cámara que podamos usar. Escribí el código a mano.'
}

// Un UPC-E es un UPC de 12 sin algunos ceros: lo contrario de expandirUpcE()
// (codigos-barras.ts).
const aUpcE = (upc: string) =>
  upc
    .replace(/^(.)(..)([0-2])0000(...)(.)$/, '$1$2$4$3$5')
    .replace(/^(.)(...)00000(..)(.)$/, '$1$2$33$4')
    .replace(/^(.)(....)00000(.)(.)$/, '$1$2$34$4')
    .replace(/^(.)(.....)0000([5-9])(.)$/, '$1$2$3$4')

// Como está impreso y como lo escribe un lector USB. La biblioteca devuelve los UPC con
// 13 números, con ceros adelante.
export function comoEstaImpreso(formato: string, texto: string) {
  if (formato === 'UPCE') return aUpcE(texto.slice(-12))
  if (/^0\d{12}$/.test(texto) && (formato === 'EAN13' || formato === 'UPCA')) return texto.slice(1)
  return texto.trim()
}

// El lector pesa cerca de 1 MB: se descarga la primera vez que se abre la cámara.
export async function prepararLector() {
  const zxing = await import('zxing-wasm/reader').catch(() => {
    throw new SinLector()
  })
  try {
    await zxing.prepareZXingModule({
      // Desde nuestro servidor; si no, lo busca en uno externo.
      overrides: { locateFile: () => wasm },
      fireImmediately: true,
    })
  } catch {
    // Para poder probar de nuevo.
    zxing.purgeZXingModule()
    throw new SinLector()
  }
  return async (imagen: ImageData) => {
    const [leido] = await zxing.readBarcodes(imagen, {
      formats: ['EAN13', 'EAN8', 'UPCA', 'UPCE', 'Code128', 'Code39', 'ITF14'],
      maxNumberOfSymbols: 1,
      textMode: 'Plain',
      tryInvert: false,
    })
    // Los ITF más cortos no tienen verificador: leídos a medias dan otro código.
    if (!leido || (leido.symbology === 'ITF' && leido.text.length !== 14)) return null
    return comoEstaImpreso(leido.format, leido.text) || null
  }
}

// Decide cuándo lo que se ve es una lectura: tiene que leerse igual dos veces, y el mismo
// código no cuenta de nuevo hasta que sale de la vista.
export function crearFiltro() {
  let candidato: string | null = null
  const vistos = new Map<string, number>()
  return (codigo: string | null, ahora: number) => {
    if (codigo === null) return false
    const visto = vistos.get(codigo)
    if (visto !== undefined && ahora - visto < ESPERA_REPETIDO) {
      vistos.set(codigo, ahora)
      return false
    }
    if (codigo !== candidato) {
      candidato = codigo
      return false
    }
    candidato = null
    vistos.set(codigo, ahora)
    return true
  }
}

// La parte del recuadro (la zona) en los píxeles del video, que se muestra recortado para
// llenar su lugar (object-cover).
export function recortar(video: HTMLVideoElement, zona: HTMLElement) {
  const v = video.getBoundingClientRect()
  const z = zona.getBoundingClientRect()
  const escala = Math.max(v.width / video.videoWidth, v.height / video.videoHeight)
  return {
    x: Math.round((z.left - v.left - (v.width - video.videoWidth * escala) / 2) / escala),
    y: Math.round((z.top - v.top - (v.height - video.videoHeight * escala) / 2) / escala),
    ancho: Math.round(z.width / escala),
    alto: Math.round(z.height / escala),
  }
}

// Suena y vibra, para no tener que mirar la pantalla. El iPhone no vibra.
export function avisarLectura(audio: AudioContext) {
  navigator.vibrate?.(60)
  const tono = audio.createOscillator()
  const volumen = audio.createGain()
  tono.frequency.value = 1200
  volumen.gain.value = 0.15
  tono.connect(volumen).connect(audio.destination)
  tono.start()
  tono.stop(audio.currentTime + 0.09)
}
