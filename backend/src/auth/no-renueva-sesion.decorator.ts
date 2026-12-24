import { SetMetadata } from '@nestjs/common';

export const NO_RENUEVA_SESION = 'noRenuevaSesion';

// Rutas que la pantalla consulta sola cada tanto. No cuentan como actividad: si
// no, una pestaña abierta sin usar nunca vencería por inactividad (HU-01-03).
export const NoRenuevaSesion = () => SetMetadata(NO_RENUEVA_SESION, true);
