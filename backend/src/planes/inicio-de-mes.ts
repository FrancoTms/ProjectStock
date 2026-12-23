// Primer día del mes siguiente a las 00:00 en la zona horaria de la empresa.
// Es cuando se aplica una baja de plan mientras la suscripción no tenga
// vencimiento (hoy el cobro es manual: HU-01-43 y HU-01-44 lo cambian).
export function inicioDelMesSiguiente(zonaHoraria: string, ahora = new Date()) {
  const partes = new Intl.DateTimeFormat('en-US', {
    timeZone: zonaHoraria,
    year: 'numeric',
    month: 'numeric',
  }).formatToParts(ahora);
  const valor = (tipo: string) =>
    Number(partes.find((parte) => parte.type === tipo)?.value);
  const anio = valor('year');
  const mes = valor('month'); // 1 a 12: como índice de Date ya es el mes siguiente
  const enUtc = Date.UTC(anio, mes, 1);
  return new Date(enUtc - desfase(zonaHoraria, new Date(enUtc)));
}

// Cuántos milisegundos está la zona adelantada respecto de UTC en ese momento.
function desfase(zonaHoraria: string, momento: Date) {
  const nombre = new Intl.DateTimeFormat('en-US', {
    timeZone: zonaHoraria,
    timeZoneName: 'longOffset',
  })
    .formatToParts(momento)
    .find((parte) => parte.type === 'timeZoneName')?.value;
  const [, signo, horas, minutos = '0'] =
    /GMT([+-])(\d{1,2})(?::(\d{2}))?/.exec(nombre ?? '') ?? [];
  if (!signo) return 0;
  const total = (Number(horas) * 60 + Number(minutos)) * 60_000;
  return signo === '-' ? -total : total;
}
