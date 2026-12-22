import 'dotenv/config';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { cargarPlanes } from '../src/planes/cargar-planes.js';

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
} finally {
  await prisma.$disconnect();
}
