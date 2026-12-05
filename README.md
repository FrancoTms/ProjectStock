# StockAI

SaaS de gestión de inventario con IA para negocios.

## Estructura
- `backend/` → API con NestJS + Prisma + MySQL
- `frontend/` → App web con React + Vite + Tailwind

## Requisitos
- Node.js 24+ (recomendado 26 LTS) y npm 11 (no actualizar a npm 12 por ahora)
- MySQL 8.4
- Git

## Puesta en marcha (primera vez)

### 1. Clonar
git clone https://github.com/FrancoTms/ProjectStock.git
cd ProjectStock
git checkout dev

### 2. Crear la base en MySQL (Workbench, conectado como root)
CREATE DATABASE stockai CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'stockai'@'localhost' IDENTIFIED BY 'stockai';
GRANT ALL PRIVILEGES ON *.* TO 'stockai'@'localhost';
FLUSH PRIVILEGES;

### 3. Backend
cd backend
npm install
cp .env.example .env
npx prisma migrate dev
npx prisma generate
npm run start:dev

Probar en Postman: GET http://localhost:3000/api/health → { "status": "ok", "db": "ok" }

### 4. Frontend (en otra terminal)
cd frontend
npm install
npm run dev

Abrir http://localhost:5173 → tiene que decir "✅ API: ok · Base: ok"

## Día a día
- Antes de empezar: `git checkout dev` y `git pull`
- Cada historia en su rama: `git checkout -b feat/<nombre>` desde `dev`
- Si alguien agregó dependencias: `npm install` en la carpeta que cambió
- Si alguien cambió el schema: `npx prisma migrate dev` (desde `backend/`)
- Si alguien agregó variables al `.env.example`: copiarlas a tu `.env`
- Commits: Conventional Commits con scope → `feat(backend): ...`, `fix(frontend): ...`
- PR siempre a `dev`, nunca a `main`