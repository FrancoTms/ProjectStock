import { SetMetadata } from '@nestjs/common';

export const PERMITE_SIN_EMPRESA = 'permiteSinEmpresa';

// Todas las rutas con sesión exigen pertenecer a una empresa, salvo las marcadas
// con @SinEmpresa(): la cuenta propia y los pasos para crear la empresa.
export const SinEmpresa = () => SetMetadata(PERMITE_SIN_EMPRESA, true);
