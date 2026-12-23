import { hash } from 'bcrypt';
import type { PrismaClient } from '../generated/prisma/client.js';

// Lo usa el seed para crear el primer administrador de StockAI con los datos
// de PLATAFORMA_ADMIN_* del .env. Si ya existe, no lo toca (ni su contraseña).
export async function crearPrimerAdmin(
  prisma: Pick<PrismaClient, 'adminPlataforma'>,
  datos: { email?: string; nombre?: string; password?: string },
) {
  const email = datos.email?.trim().toLowerCase();
  const { password } = datos;
  if (!email || !password) return 'sin-datos' as const;
  // La misma política que las contraseñas de los usuarios.
  if (
    password.length < 8 ||
    !/\p{Lu}/u.test(password) ||
    !/\d/.test(password)
  ) {
    throw new Error(
      'PLATAFORMA_ADMIN_PASSWORD debe tener al menos 8 caracteres, una mayúscula y un número',
    );
  }
  const existente = await prisma.adminPlataforma.findUnique({
    where: { email },
  });
  if (existente) return 'existente' as const;
  await prisma.adminPlataforma.create({
    data: {
      email,
      nombre: datos.nombre?.trim() || 'Administrador StockAI',
      // Igual que BCRYPT_ROUNDS de auth.service.
      passwordHash: await hash(password, 12),
    },
  });
  return 'creado' as const;
}
