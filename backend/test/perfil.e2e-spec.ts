import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

describe('Perfil personal (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const email = 'ana@perfil-e2e.test';
  const otroEmail = 'beto@perfil-e2e.test';
  const nuevoEmail = 'ana.nueva@perfil-e2e.test';
  const password = 'Segura123';
  const nueva = 'Distinta456';

  const servidor = () => request(app.getHttpServer());
  const login = (correo = email, clave = password) =>
    servidor().post('/api/auth/login').send({ email: correo, password: clave });
  const ingresar = async (): Promise<string> =>
    (await login().expect(200)).body.token;
  const conToken = <T extends request.Test>(req: T, token: string) =>
    req.set('Authorization', `Bearer ${token}`);
  const verPerfil = (token: string) =>
    conToken(servidor().get('/api/perfil'), token);
  const editar = (token: string, datos: object) =>
    conToken(servidor().patch('/api/perfil'), token).send(datos);
  const cambiarPassword = (token: string, datos: object) =>
    conToken(servidor().patch('/api/perfil/password'), token).send(datos);
  const limpiar = () =>
    prisma.usuario.deleteMany({
      where: { email: { in: [email, otroEmail, nuevoEmail] } },
    });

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
    for (const [nombre, correo] of [
      ['Ana', email],
      ['Beto', otroEmail],
    ]) {
      await servidor()
        .post('/api/auth/registro')
        .send({ nombre, email: correo, password })
        .expect(201);
    }
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  it('pide estar autenticado', async () => {
    await servidor().get('/api/perfil').expect(401);
    await servidor().patch('/api/perfil').send({ nombre: 'X' }).expect(401);
  });

  it('muestra nombre y correo, sin la contraseña', async () => {
    const res = await verPerfil(await ingresar()).expect(200);
    expect(res.body).toMatchObject({ nombre: 'Ana', apellido: null, email });
    expect(res.body).not.toHaveProperty('passwordHash');
  });

  it('actualiza solo los datos enviados y registra la fecha', async () => {
    const token = await ingresar();
    const antes = (await verPerfil(token).expect(200)).body;

    const res = await editar(token, { apellido: '  García ' }).expect(200);
    expect(res.body).toMatchObject({ nombre: 'Ana', apellido: 'García' });
    expect(new Date(res.body.actualizadoEn).getTime()).toBeGreaterThan(
      new Date(antes.actualizadoEn).getTime(),
    );

    // Un apellido vacío lo borra.
    const borrado = await editar(token, { apellido: '' }).expect(200);
    expect(borrado.body.apellido).toBeNull();
  });

  it('cambia el correo y permite ingresar con el nuevo', async () => {
    const token = await ingresar();
    const res = await editar(token, { email: ' Ana.Nueva@Perfil-E2E.test ' });
    expect(res.status).toBe(200);
    expect(res.body.email).toBe(nuevoEmail);
    await login(nuevoEmail).expect(200);
  });

  it('rechaza un correo que ya usa otra cuenta', async () => {
    const res = await editar(await ingresar(), { email: otroEmail }).expect(
      409,
    );
    expect(res.body.message).toBe('Ese correo ya está en uso');
  });

  it('valida los datos y no guarda nada si hay un error', async () => {
    const token = await ingresar();
    await editar(token, { nombre: '   ' }).expect(400);
    await editar(token, { nombre: null }).expect(400);
    await editar(token, { email: 'no-es-correo' }).expect(400);
    // Campos que no se pueden editar desde el perfil.
    await editar(token, { activo: false }).expect(400);
    await editar(token, { negocioId: 'otro' }).expect(400);

    const res = await verPerfil(token).expect(200);
    expect(res.body).toMatchObject({ nombre: 'Ana', email });
  });

  it('cambia la contraseña con la actual y cierra las demás sesiones', async () => {
    const otraSesion = await ingresar();
    const token = await ingresar();

    await cambiarPassword(token, {
      passwordActual: password,
      passwordNueva: nueva,
    }).expect(204);

    await verPerfil(token).expect(200);
    await verPerfil(otraSesion).expect(401);
    await login(email, password).expect(401);
    await login(email, nueva).expect(200);
  });

  it('rechaza el cambio si la contraseña actual es incorrecta', async () => {
    const token = await ingresar();
    const res = await cambiarPassword(token, {
      passwordActual: 'Incorrecta1',
      passwordNueva: nueva,
    }).expect(400);
    expect(res.body.message).toBe('La contraseña actual no es correcta');
    await login(email, password).expect(200);
  });

  it('rechaza una contraseña nueva que no cumple la política', async () => {
    const token = await ingresar();
    for (const passwordNueva of ['corta1A', 'sinmayuscula1', 'SinNumero']) {
      await cambiarPassword(token, {
        passwordActual: password,
        passwordNueva,
      }).expect(400);
    }
    await login(email, password).expect(200);
  });
});
