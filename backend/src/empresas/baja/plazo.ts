import { fechaLocal, sumarDias } from '../../planes/vencimiento.js';

// Durante estos días StockAI puede volver atrás la baja de una empresa (HU-01-33).
export const DIAS_PARA_REVERTIR = 30;

// El último día para revertirla, en la zona horaria de la empresa: "2027-01-31".
export const reversibleHasta = (bajaEn: Date, zonaHoraria: string) =>
  sumarDias(fechaLocal(bajaEn, zonaHoraria), DIAS_PARA_REVERTIR);

export const sePuedeRevertir = (
  bajaEn: Date,
  zonaHoraria: string,
  ahora = new Date(),
) => fechaLocal(ahora, zonaHoraria) <= reversibleHasta(bajaEn, zonaHoraria);
