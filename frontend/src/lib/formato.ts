type Opciones = { moneda?: string; zonaHoraria?: string; cargando?: boolean }

// En las pantallas de la empresa se usa con useFormato() (lib/preferencias.ts).
export function crearFormato({ moneda = 'ARS', zonaHoraria, cargando = false }: Opciones = {}) {
  const fechas = (conHora: boolean) =>
    new Intl.DateTimeFormat('es-AR', {
      dateStyle: 'short',
      timeStyle: conHora ? 'short' : undefined,
      timeZone: zonaHoraria,
    })
  const importes = new Intl.NumberFormat('es-AR', { style: 'currency', currency: moneda })

  return {
    fecha: (valor: string | null, conHora = false) => {
      if (!valor) return '—'
      return cargando ? '…' : fechas(conHora).format(new Date(valor))
    },
    // Los importes llegan como texto (Decimal).
    importe: (valor: string | number | null) => {
      if (valor === null) return '—'
      return cargando ? '…' : importes.format(Number(valor))
    },
  }
}
