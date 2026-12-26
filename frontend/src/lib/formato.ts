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
    // Un día sin hora ("2027-01-31"): es el mismo en cualquier zona.
    dia: (valor: string) =>
      new Intl.DateTimeFormat('es-AR', { dateStyle: 'short', timeZone: 'UTC' }).format(
        new Date(valor),
      ),
    // Qué día es en la zona de la empresa, como lo usa <input type="date">.
    hoy: () =>
      new Intl.DateTimeFormat('en-CA', {
        timeZone: zonaHoraria,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date()),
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
