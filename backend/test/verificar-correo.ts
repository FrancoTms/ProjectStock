import type { PrismaService } from './../src/prisma/prisma.service.js';

// Para los tests que necesitan una cuenta ya verificada, sin pasar por el
// enlace: sin eso no se puede crear una empresa (HU-01-14).
export const verificarCorreo = (prisma: PrismaService, email: string) =>
  prisma.usuario.update({ where: { email }, data: { emailVerificado: true } });
