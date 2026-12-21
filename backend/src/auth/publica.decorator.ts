import { SetMetadata } from '@nestjs/common';

export const ES_PUBLICA = 'esPublica';

// Todas las rutas exigen sesión salvo las marcadas con @Publica().
export const Publica = () => SetMetadata(ES_PUBLICA, true);
