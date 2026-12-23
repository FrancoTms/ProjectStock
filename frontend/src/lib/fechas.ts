const fechaHora = new Intl.DateTimeFormat('es-AR', { dateStyle: 'short', timeStyle: 'short' })
const fecha = new Intl.DateTimeFormat('es-AR', { dateStyle: 'short' })

export const formatearFecha = (valor: string | null, conHora = false) =>
  valor ? (conHora ? fechaHora : fecha).format(new Date(valor)) : '—'
