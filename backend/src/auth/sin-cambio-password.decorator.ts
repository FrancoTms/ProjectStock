import { SetMetadata } from '@nestjs/common';

export const PERMITE_SIN_CAMBIO = 'permiteSinCambioPassword';

// Rutas que puede usar quien todavía tiene la contraseña inicial (HU-01-13):
// ver su cuenta, cambiar la contraseña y cerrar sesión.
export const SinCambioPassword = () => SetMetadata(PERMITE_SIN_CAMBIO, true);
