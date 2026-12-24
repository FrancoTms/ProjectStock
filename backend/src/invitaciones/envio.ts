import type { ConfigService } from '@nestjs/config';

const HORAS_VALIDEZ = 72;

export const TEXTO_VALIDEZ = `El enlace vence en ${HORAS_VALIDEZ} horas y se puede usar una sola vez.`;

// Fechas de una invitación que se manda (o se vuelve a mandar) ahora.
export const envio = () => {
  const enviadaEn = new Date();
  const expiraEn = new Date(enviadaEn.getTime() + HORAS_VALIDEZ * 3_600_000);
  return { enviadaEn, expiraEn };
};

// El token va después del # para que no quede en los logs de los servidores.
export const enlaceInvitacion = (config: ConfigService, token: string) => {
  const web = config.get<string>('WEB_URL') ?? 'http://localhost:5173';
  return `${web}/invitacion#${token}`;
};
