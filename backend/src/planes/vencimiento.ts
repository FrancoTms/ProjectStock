import { desfase } from './inicio-de-mes.js';

// Reglas del vencimiento de la suscripción (HU-01-43). Todo se cuenta en días de
// calendario de la empresa: el plan rige hasta el final del día en que vence.
export const DIAS_DE_AVISO = 7;
export const DIAS_DE_GRACIA = 5;

// Hora local de la empresa desde la que se avisa: nadie recibe un correo de
// madrugada.
export const HORA_DE_AVISO = 9;

const DIA = 86_400_000;

// AL_DIA: falta más de una semana, o no tiene vencimiento.
// EN_GRACIA: venció, pero sigue con el servicio completo.
// VENCIDO: terminó la gracia; la empresa queda en modo consulta.
export type Situacion = 'AL_DIA' | 'POR_VENCER' | 'EN_GRACIA' | 'VENCIDO';

// Las fechas sin hora van como texto: "2027-01-31".
export const fechaLocal = (momento: Date, zonaHoraria: string) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: zonaHoraria,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(momento);

export const horaLocal = (momento: Date, zonaHoraria: string) =>
  Number(
    new Intl.DateTimeFormat('en-US', {
      timeZone: zonaHoraria,
      hour: 'numeric',
      hourCycle: 'h23',
    }).format(momento),
  );

const enUtc = (fecha: string) => Date.parse(`${fecha}T00:00:00Z`);

export const sumarDias = (fecha: string, dias: number) =>
  new Date(enUtc(fecha) + dias * DIA).toISOString().slice(0, 10);

// Cuántos días van de una fecha a otra; negativo = la segunda es anterior.
export const diasEntre = (desde: string, hasta: string) =>
  Math.round((enUtc(hasta) - enUtc(desde)) / DIA);

// Mismo día del mes siguiente, o el último si ese mes es más corto.
export function sumarUnMes(fecha: string) {
  const [anio, mes, dia] = fecha.split('-').map(Number);
  const ultimo = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate();
  return new Date(Date.UTC(anio, mes, Math.min(dia, ultimo)))
    .toISOString()
    .slice(0, 10);
}

// Último instante de ese día en la zona horaria de la empresa.
export function finDelDia(fecha: string, zonaHoraria: string) {
  const siguiente = enUtc(fecha) + DIA;
  return new Date(siguiente - desfase(zonaHoraria, new Date(siguiente)) - 1);
}

// Días que faltan para el vencimiento: 0 = vence hoy, negativo = ya venció.
export const diasParaVencer = (
  venceEn: Date,
  zonaHoraria: string,
  ahora = new Date(),
) =>
  diasEntre(fechaLocal(ahora, zonaHoraria), fechaLocal(venceEn, zonaHoraria));

// Se calcula con la fecha en cada pedido: el modo consulta empieza y termina en
// el momento, sin esperar a ninguna tarea programada.
export function vencimientoDe(
  venceEn: Date | null,
  zonaHoraria: string,
  ahora = new Date(),
) {
  if (!venceEn) {
    return {
      situacion: 'AL_DIA' as Situacion,
      venceEn,
      graciaHasta: null,
      dias: null,
    };
  }
  const graciaHasta = finDelDia(
    sumarDias(fechaLocal(venceEn, zonaHoraria), DIAS_DE_GRACIA),
    zonaHoraria,
  );
  const dias = diasParaVencer(venceEn, zonaHoraria, ahora);
  let situacion: Situacion = 'AL_DIA';
  if (ahora > graciaHasta) situacion = 'VENCIDO';
  else if (ahora > venceEn) situacion = 'EN_GRACIA';
  else if (dias <= DIAS_DE_AVISO) situacion = 'POR_VENCER';
  return { situacion, venceEn, graciaHasta, dias };
}

export const enModoConsulta = (
  venceEn: Date | null | undefined,
  zonaHoraria: string,
  ahora = new Date(),
) =>
  // Lo primero evita la cuenta en casi todos los pedidos.
  !!venceEn &&
  ahora > venceEn &&
  vencimientoDe(venceEn, zonaHoraria, ahora).situacion === 'VENCIDO';
