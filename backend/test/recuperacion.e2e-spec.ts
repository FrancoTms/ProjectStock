import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { type Correo, CorreoService } from './../src/correo/correo.service.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

describe('Recuperación y restablecimiento de contraseña (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const email = 'ana@recuperacion-e2e.test';
  const password = 'Segura123';
  const nueva = 'Distinta456';
  const enviar = vi.fn<(correo: Correo) => Promise<void>>();

  const post = (ruta: string, datos: object) =>
    request(app.getHttpServer()).post(`/api/auth/${ruta}`).send(datos);
  const solicitar = (correo = email) =>
    post('recuperacion', { email: correo }).expect(202);
  const restablecer = (token: string, clave = nueva) =>
    post('restablecimiento', { token, password: clave });
  const login = (clave: string) => post('login', { email, password: clave });

  // El correo se envía después de responder, por eso hay que esperarlo.
  const pedirToken = async () => {
    const previos = enviar.mock.calls.length;
    await solicitar();
    await vi.waitFor(() => expect(enviar).toHaveBeenCalledTimes(previos + 1));
    const { texto } = enviar.mock.calls[previos][0];
    return /\/restablecer#(\S+)/.exec(texto)![1];
  };
  const limpiar = () => prisma.usuario.deleteMany({ where: { email } });

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(CorreoService)
      .useValue({ enviar })
      .compile();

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
    enviar.mockReset();
    enviar.mockResolvedValue();
    await limpiar();
    await post('registro', { nombre: 'Ana', email, password }).expect(201);
    enviar.mockClear(); // el de verificación del registro
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  it('envía un enlace que vence en 30 minutos y guarda solo su hash', async () => {
    const token = await pedirToken();

    expect(enviar.mock.calls[0][0].para).toBe(email);
    const fila = await prisma.recuperacionPassword.findFirstOrThrow({
      where: { usuario: { email } },
    });
    expect(fila.tokenHash).not.toContain(token);
    const minutos = (fila.expiraEn.getTime() - Date.now()) / 60_000;
    expect(minutos).toBeGreaterThan(29);
    expect(minutos).toBeLessThanOrEqual(30);
  });

  it('responde lo mismo si el correo no existe, sin enviar nada', async () => {
    const sinCuenta = await solicitar('nadie@recuperacion-e2e.test');
    const conCuenta = await solicitar();

    expect(sinCuenta.body).toEqual(conCuenta.body);
    await vi.waitFor(() => expect(enviar).toHaveBeenCalled());
    expect(enviar).toHaveBeenCalledTimes(1);
    expect(enviar.mock.calls[0][0].para).toBe(email);
  });

  it('responde lo mismo si falla el servidor de correo', async () => {
    enviar.mockRejectedValue(new Error('SMTP caído'));
    await pedirToken();
  });

  it('rechaza un correo inválido', async () => {
    await post('recuperacion', { email: 'no-es-un-correo' }).expect(400);
  });

  it('cambia la contraseña y permite ingresar solo con la nueva', async () => {
    await restablecer(await pedirToken()).expect(204);

    await login(password).expect(401);
    await login(nueva).expect(200);
  });

  it('cierra todas las sesiones activas', async () => {
    const { body } = await login(password).expect(200);
    await restablecer(await pedirToken()).expect(204);

    await request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${body.token}`)
      .expect(401);
  });

  it('desbloquea la cuenta', async () => {
    for (let i = 0; i < 5; i++) await login('Incorrecta1');
    await login(password).expect(403);

    await restablecer(await pedirToken()).expect(204);
    await login(nueva).expect(200);
  });

  it('el enlace es de un solo uso y anula los demás pendientes', async () => {
    const [uno, otro] = [await pedirToken(), await pedirToken()];
    await restablecer(uno).expect(204);

    await restablecer(uno, 'Tercera789').expect(410);
    await restablecer(otro, 'Tercera789').expect(410);
    await login(nueva).expect(200);
  });

  it('con usos simultáneos solo funciona uno', async () => {
    const tokens = [await pedirToken(), await pedirToken()];
    const respuestas = await Promise.all(
      [...tokens, ...tokens].map((token) => restablecer(token)),
    );

    const estados = respuestas
      .map(({ status }) => status)
      .sort((a, b) => a - b);
    expect(estados).toEqual([204, 410, 410, 410]);
  });

  it('rechaza un enlace vencido o inventado', async () => {
    const token = await pedirToken();
    await prisma.recuperacionPassword.updateMany({
      where: { usuario: { email } },
      data: { expiraEn: new Date(Date.now() - 1000) },
    });

    await restablecer(token).expect(410);
    await restablecer('inventado').expect(410);
    await login(password).expect(200);
  });

  it('una contraseña que no cumple la política no gasta el enlace', async () => {
    const token = await pedirToken();
    for (const mala of ['Corta1', 'sinmayuscula1', 'SinNumero']) {
      await restablecer(token, mala).expect(400);
    }
    await login(password).expect(200);
    await restablecer(token).expect(204);
  });
});
