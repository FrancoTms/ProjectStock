import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

describe('Inicio y cierre de sesión (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const email = 'ana@sesion-e2e.test';
  const password = 'Segura123';
  const GENERICO = 'Correo o contraseña incorrectos';

  const login = (datos: object = {}) =>
    request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email, password, ...datos });
  const yo = (token: string) =>
    request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`);
  const logout = (token: string) =>
    request(app.getHttpServer())
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${token}`);
  const ingresar = async (): Promise<string> =>
    (await login().expect(200)).body.token;
  const fallar = async (veces: number) => {
    for (let i = 0; i < veces; i++) {
      const res = await login({ password: 'Incorrecta1' }).expect(401);
      expect(res.body.message).toBe(GENERICO);
    }
  };
  const limpiar = () => prisma.usuario.deleteMany({ where: { email } });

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
    await request(app.getHttpServer())
      .post('/api/auth/registro')
      .send({ nombre: 'Ana', email, password })
      .expect(201);
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  it('ingresa con credenciales válidas y da acceso a rutas protegidas', async () => {
    const res = await login({ email: ` ${email.toUpperCase()} ` }).expect(200);
    const usuario = {
      id: expect.any(String),
      nombre: 'Ana',
      email,
      negocioId: null,
      esCompartida: false,
      passwordInicial: false,
      emailVerificado: false,
    };
    expect(res.body).toEqual({ token: expect.any(String), usuario });

    const me = await yo(res.body.token).expect(200);
    expect(me.body).toEqual({
      ...usuario,
      estadoEmpresa: null,
      soloConsulta: false,
    });
  });

  it('no revela si falló el correo o la contraseña', async () => {
    const sinCuenta = await login({ email: 'nadie@sesion-e2e.test' });
    const malaClave = await login({ password: 'Incorrecta1' });

    expect(sinCuenta.status).toBe(401);
    expect(sinCuenta.body).toEqual(malaClave.body);
    expect(sinCuenta.body.message).toBe(GENERICO);
  });

  it('bloquea 15 minutos al quinto intento fallido', async () => {
    await fallar(4);
    const quinto = await login({ password: 'Incorrecta1' }).expect(403);
    expect(quinto.body.message).toContain('en 15 minutos');

    // Bloqueada: tampoco entra con la contraseña correcta.
    await login().expect(403);

    await prisma.usuario.update({
      where: { email },
      data: { bloqueadoHasta: new Date(Date.now() - 1000) },
    });
    await login().expect(200);
  });

  it('un ingreso correcto reinicia la cuenta de intentos', async () => {
    await fallar(4);
    await login().expect(200);
    await fallar(4);
    await login().expect(200);
  });

  it('con intentos simultáneos también bloquea', async () => {
    await Promise.all(
      Array.from({ length: 8 }, () => login({ password: 'Incorrecta1' })),
    );
    await login().expect(403);
  });

  it('no deja ingresar a una cuenta desactivada y corta sus sesiones', async () => {
    const token = await ingresar();
    await prisma.usuario.update({ where: { email }, data: { activo: false } });

    await yo(token).expect(401);
    const res = await login().expect(403);
    expect(res.body.message).toContain('desactivada');
  });

  it('al cerrar sesión el token deja de servir, sin afectar otras sesiones', async () => {
    const [una, otra] = [await ingresar(), await ingresar()];

    await logout(una).expect(204);

    await yo(una).expect(401);
    await yo(otra).expect(200);
  });

  it('vence por inactividad', async () => {
    const token = await ingresar();
    await prisma.sesion.updateMany({
      where: { usuario: { email } },
      data: { expiraEn: new Date(Date.now() - 1000) },
    });

    await yo(token).expect(401);
  });

  it('el uso corre el vencimiento', async () => {
    const token = await ingresar();
    const casiVencida = new Date(Date.now() + 5_000);
    await prisma.sesion.updateMany({
      where: { usuario: { email } },
      data: { expiraEn: casiVencida },
    });

    await yo(token).expect(200);

    const sesion = await prisma.sesion.findFirstOrThrow({
      where: { usuario: { email } },
    });
    expect(sesion.expiraEn.getTime()).toBeGreaterThan(casiVencida.getTime());
  });

  it.each([
    ['sin token', undefined],
    ['con un token inventado', 'Bearer abc.def.ghi'],
    [
      'con un token sin firma',
      `Bearer ${Buffer.from('{"alg":"none"}').toString('base64url')}.${Buffer.from('{"sid":"x"}').toString('base64url')}.`,
    ],
  ])('rechaza rutas protegidas %s', async (_caso, authorization) => {
    const req = request(app.getHttpServer()).get('/api/auth/me');
    if (authorization) void req.set('Authorization', authorization);
    await req.expect(401);
  });
});
