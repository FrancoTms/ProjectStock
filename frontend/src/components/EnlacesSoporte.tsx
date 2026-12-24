import { Fragment } from 'react'
import { CONTACTOS_SOPORTE } from '@/lib/soporte'

// Dentro de una frase: "escribinos por correo a … o por WhatsApp al …".
export function EnlacesSoporte() {
  return CONTACTOS_SOPORTE.map(({ tipo, texto, enlace }, i) => (
    <Fragment key={tipo}>
      {i > 0 && ' o '}
      {tipo === 'correo' ? 'por correo a ' : 'por WhatsApp al '}
      <a
        href={enlace}
        className="font-medium underline"
        {...(tipo === 'whatsapp' && { target: '_blank', rel: 'noreferrer' })}
      >
        {texto}
      </a>
    </Fragment>
  ))
}
