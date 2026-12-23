import 'dotenv/config';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { cargarPlanes } from '../src/planes/cargar-planes.js';
import { crearPrimerAdmin } from '../src/plataforma/primer-admin.js';

const url = new URL(process.env['DATABASE_URL'] ?? '');
const prisma = new PrismaClient({
  adapter: new PrismaMariaDb({
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.slice(1),
  }),
});

try {
  await cargarPlanes(prisma);
  console.log('Seed: planes cargados');

  const admin = await crearPrimerAdmin(prisma, {
    email: process.env['PLATAFORMA_ADMIN_EMAIL'],
    nombre: process.env['PLATAFORMA_ADMIN_NOMBRE'],
    password: process.env['PLATAFORMA_ADMIN_PASSWORD'],
  });
  console.log(
    {
      creado: 'Seed: administrador de StockAI creado',
      existente: 'Seed: el administrador de StockAI ya existía',
      'sin-datos':
        'Seed: sin PLATAFORMA_ADMIN_EMAIL y PLATAFORMA_ADMIN_PASSWORD no se crea el administrador de StockAI',
    }[admin],
  );
} finally {
  await prisma.$disconnect();
}
