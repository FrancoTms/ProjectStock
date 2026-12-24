import { SetMetadata } from '@nestjs/common';

export const PERMITE_EN_CONSULTA = 'permiteEnModoConsulta';

// Con el plan vencido y sin gracia, la empresa solo puede consultar (HU-01-43):
// se rechaza todo lo que no sea GET, salvo las rutas marcadas con
// @EnModoConsulta(). Es para lo que no registra operaciones: gestionar el plan,
// marcar avisos como leídos, o una consulta o exportación que vaya por POST.
export const EnModoConsulta = () => SetMetadata(PERMITE_EN_CONSULTA, true);
