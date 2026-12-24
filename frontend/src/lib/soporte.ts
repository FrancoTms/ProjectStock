// Contacto de StockAI para las empresas (ayuda, plan vencido, cuenta suspendida).
// Se configura en frontend/.env: correo, WhatsApp o los dos (HU-01-34).
const correo = import.meta.env.VITE_CONTACTO_STOCKAI?.trim()
const whatsapp = import.meta.env.VITE_WHATSAPP_STOCKAI?.trim()

export type ContactoSoporte = { tipo: 'correo' | 'whatsapp'; texto: string; enlace: string }

const porCorreo = (texto: string): ContactoSoporte => ({
  tipo: 'correo',
  texto,
  enlace: `mailto:${texto}`,
})

// wa.me pide solo los números, con el código de país.
const porWhatsapp = (texto: string): ContactoSoporte => ({
  tipo: 'whatsapp',
  texto,
  enlace: `https://wa.me/${texto.replace(/\D/g, '')}`,
})

const configurados = [
  ...(correo ? [porCorreo(correo)] : []),
  ...(whatsapp ? [porWhatsapp(whatsapp)] : []),
]

// Nunca queda vacío: siempre hay un medio de contacto.
export const CONTACTOS_SOPORTE: ContactoSoporte[] = configurados.length
  ? configurados
  : [porCorreo('soporte@stockai.com.ar')]
