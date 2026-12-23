import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { hash } from 'bcrypt';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { crearPrimerAdmin } from './../src/plataforma/primer-admin.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { borrarUsuarios } from './borrar-usuarios.js';

describe('Acceso al panel de StockAI (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@plataforma-e2e.test';
  const email = `admin${DOMINIO}`;
  const password = 'Plataforma123';

  const servidor = () => request(app.getHttpServer());
  const login = (datos: { email: string; password: string }) =>
    servidor().post('/api/plataforma/auth/login').send(datos);
  const yo = (token: string) =>
    servidor()
      .get('/api/plataforma/auth/me')
      .set('Authorization', `Bearer ${token}`);
  const limpiar = async () => {
    await prisma.adminPlataforma.deleteMany({
      where: { email: { endsWith: DOMINIO } },
    });
    await borrarUsuarios(prisma, { email: { endsWith: DOMINIO } });
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await limpiar();
    await prisma.adminPlataforma.create({
      data: {
        email,
        nombre: 'Equipo StockAI',
        passwordHash: await hash(password, 12),
      },
    });
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  it('un administrador activo ingresa al panel', async () => {
    const res = await login({ email: ` ADMIN${DOMINIO} `, password }).expect(
      200,
    );
    expect(res.body.admin).toMatchObject({ email, nombre: 'Equipo StockAI' });
    const me = await yo(res.body.token).expect(200);
    expect(me.body.email).toBe(email);
    const admin = await prisma.adminPlataforma.findUniqueOrThrow({
      where: { email },
    });
    expect(admin.ultimoAcceso).not.toBeNull();
  });

  it('no revela si el correo existe', async () => {
    let res = await login({ email, password: 'Incorrecta1' }).expect(401);
    expect(res.body.message).toBe('Correo o contraseña incorrectos');
    res = await login({ email: `nadie${DOMINIO}`, password }).expect(401);
    expect(res.body.message).toBe('Correo o contraseña incorrectos');
  });

  it('se bloquea por 15 minutos tras 5 intentos fallidos', async () => {
    for (let i = 0; i < 4; i++) {
      await login({ email, password: 'Incorrecta1' }).expect(401);
    }
    let res = await login({ email, password: 'Incorrecta1' }).expect(403);
    expect(res.body.message).toContain('Probá de nuevo en 15 minutos');
    res = await login({ email, password }).expect(403);
    expect(res.body.message).toContain('bloqueada');
  });

  it('una cuenta desactivada no ingresa y pierde sus sesiones', async () => {
    const { body } = await login({ email, password }).expect(200);
    await prisma.adminPlataforma.update({
      where: { email },
      data: { activo: false },
    });
    await yo(body.token).expect(401);
    const res = await login({ email, password }).expect(403);
    expect(res.body.message).toBe('Tu cuenta del panel está desactivada.');
  });

  it('los usuarios de las empresas no acceden al panel', async () => {
    const usuario = `ana${DOMINIO}`;
    await servidor()
      .post('/api/auth/registro')
      .send({ nombre: 'Ana', email: usuario, password })
      .expect(201);
    // Sus credenciales no sirven en el panel.
    await login({ email: usuario, password }).expect(401);

    // Ni su token.
    const empresa = await servidor()
      .post('/api/auth/login')
      .send({ email: usuario, password })
      .expect(200);
    await yo(empresa.body.token).expect(401);

    // Y el token del panel no sirve en la aplicación de las empresas.
    const panel = await login({ email, password }).expect(200);
    await servidor()
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${panel.body.token}`)
      .expect(401);
  });

  it('cierra la sesión y la sesión vence por inactividad', async () => {
    let { body } = await login({ email, password }).expect(200);
    await servidor()
      .post('/api/plataforma/auth/logout')
      .set('Authorization', `Bearer ${body.token}`)
      .expect(204);
    await yo(body.token).expect(401);

    ({ body } = await login({ email, password }).expect(200));
    const admin = await prisma.adminPlataforma.findUniqueOrThrow({
      where: { email },
    });
    await prisma.sesionPlataforma.updateMany({
      where: { adminId: admin.id },
      data: { expiraEn: new Date(Date.now() - 1000) },
    });
    await yo(body.token).expect(401);
  });

  it('pide estar autenticado', async () => {
    await servidor().get('/api/plataforma/auth/me').expect(401);
    await yo('no-es-un-token').expect(401);
  });

  describe('primer administrador (seed)', () => {
    const otro = `seed${DOMINIO}`;

    it('lo crea una sola vez y no cambia su contraseña', async () => {
      expect(
        await crearPrimerAdmin(prisma, { email: otro, password: 'Inicial123' }),
      ).toBe('creado');
      expect(
        await crearPrimerAdmin(prisma, { email: otro, password: 'Otra12345' }),
      ).toBe('existente');
      await login({ email: otro, password: 'Inicial123' }).expect(200);
    });

    it('sin datos no crea nada y exige una contraseña segura', async () => {
      expect(await crearPrimerAdmin(prisma, {})).toBe('sin-datos');
      await expect(
        crearPrimerAdmin(prisma, { email: otro, password: 'corta' }),
      ).rejects.toThrow('PLATAFORMA_ADMIN_PASSWORD');
    });
  });
});
