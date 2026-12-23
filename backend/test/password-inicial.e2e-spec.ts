import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { cargarPlanes } from './../src/planes/cargar-planes.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { borrarEmpresas } from './borrar-empresas.js';
import { borrarUsuarios } from './borrar-usuarios.js';
import { verificarCorreo } from './verificar-correo.js';

describe('Cambio obligatorio de contraseña inicial (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@password-inicial-e2e.test';
  const SUFIJO = ' password-inicial-e2e';
  const password = 'Segura123';
  const inicial = 'Inicial123';
  const propia = 'Propia456';

  let dueno: string;
  let negocioId: string;
  let roles: Record<string, string>;

  const servidor = () => request(app.getHttpServer());
  const como = (token: string) => ({
    get: (url: string) =>
      servidor().get(`/api${url}`).set('Authorization', `Bearer ${token}`),
    post: (url: string) =>
      servidor().post(`/api${url}`).set('Authorization', `Bearer ${token}`),
    patch: (url: string) =>
      servidor().patch(`/api${url}`).set('Authorization', `Bearer ${token}`),
  });
  const login = (nombre: string, clave: string) =>
    servidor()
      .post('/api/auth/login')
      .send({ email: `${nombre}${DOMINIO}`, password: clave })
      .expect(200);
  const cambiarPlan = (codigo: string) =>
    prisma.suscripcion.update({
      where: { negocioId },
      data: { plan: { connect: { codigo } } },
    });
  const crear = (nombre: string, clave = 'EMPLEADO') =>
    como(dueno)
      .post('/usuarios')
      .send({
        nombre,
        email: `${nombre}${DOMINIO}`,
        password: inicial,
        rolId: roles[clave],
      })
      .expect(201);
  const cambiar = (token: string, actual: string, nueva: string) =>
    como(token)
      .patch('/perfil/password')
      .send({ passwordActual: actual, passwordNueva: nueva });
  const limpiar = async () => {
    await borrarUsuarios(prisma, { email: { endsWith: DOMINIO } });
    await borrarEmpresas(prisma, { nombre: { endsWith: SUFIJO } });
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
    await cargarPlanes(prisma);
  });

  beforeEach(async () => {
    await limpiar();
    await servidor()
      .post('/api/auth/registro')
      .send({ nombre: 'dueno', email: `dueno${DOMINIO}`, password })
      .expect(201);
    await verificarCorreo(prisma, `dueno${DOMINIO}`);
    dueno = (await login('dueno', password)).body.token;
    const res = await como(dueno)
      .post('/empresas')
      .send({ nombre: `Kiosco${SUFIJO}`, plan: 'BASICO' })
      .expect(201);
    negocioId = res.body.id;
    const lista = await prisma.rol.findMany({ where: { negocioId } });
    roles = Object.fromEntries(lista.map((r) => [r.clave, r.id]));
    await cambiarPlan('COMPLETO');
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  it('hasta cambiar la contraseña inicial solo puede cambiarla', async () => {
    const creado = await crear('beto');
    expect(creado.body.passwordInicial).toBe(true);

    const res = await login('beto', inicial);
    expect(res.body.usuario.passwordInicial).toBe(true);
    const token = res.body.token as string;

    for (const url of ['/empresas/actual', '/permisos/mios']) {
      const rechazo = await como(token).get(url).expect(403);
      expect(rechazo.body).toMatchObject({
        codigo: 'CAMBIO_PASSWORD_REQUERIDO',
        message: 'Antes de seguir tenés que definir tu propia contraseña',
      });
    }
    await como(token).patch('/perfil').send({ nombre: 'Otro' }).expect(403);
    // Puede ver su cuenta.
    const me = await como(token).get('/auth/me').expect(200);
    expect(me.body.passwordInicial).toBe(true);
    // El correo lo definió el administrador: no se pide verificarlo.
    expect(me.body.emailVerificado).toBe(true);
    await como(token).get('/perfil').expect(200);
  });

  it('al cambiarla entra al panel y no se le vuelve a pedir', async () => {
    await crear('beto');
    const token = (await login('beto', inicial)).body.token as string;

    await cambiar(token, inicial, propia).expect(204);
    // Sigue en la misma sesión, sin volver a ingresar.
    await como(token).get('/empresas/actual').expect(200);
    const me = await como(token).get('/auth/me').expect(200);
    expect(me.body.passwordInicial).toBe(false);

    const otraVez = await login('beto', propia);
    expect(otraVez.body.usuario.passwordInicial).toBe(false);
  });

  it('la nueva tiene que cumplir la política y ser distinta de la inicial', async () => {
    await crear('beto');
    const token = (await login('beto', inicial)).body.token as string;

    const igual = await cambiar(token, inicial, inicial).expect(400);
    expect(igual.body.message).toMatch(/distinta/);
    await cambiar(token, inicial, 'corta').expect(400);
    await cambiar(token, 'Incorrecta1', propia).expect(400);
    await como(token).get('/empresas/actual').expect(403);
  });

  it('puede cerrar sesión sin cambiarla', async () => {
    await crear('beto');
    const token = (await login('beto', inicial)).body.token as string;
    await como(token).post('/auth/logout').expect(204);
    await como(token).get('/auth/me').expect(401);
  });

  it('si el administrador le pone otra contraseña, la vuelve a pedir', async () => {
    const creado = await crear('beto');
    let token = (await login('beto', inicial)).body.token as string;
    await cambiar(token, inicial, propia).expect(204);

    await como(dueno)
      .patch(`/usuarios/${creado.body.id}/password`)
      .send({ password: inicial })
      .expect(204);
    token = (await login('beto', inicial)).body.token as string;
    await como(token).get('/empresas/actual').expect(403);
  });

  it('no aplica a la cuenta compartida del plan Intermedio', async () => {
    await cambiarPlan('INTERMEDIO');
    const creado = await crear('local');
    expect(creado.body).toMatchObject({
      esCompartida: true,
      passwordInicial: false,
    });
    const token = (await login('local', inicial)).body.token as string;
    await como(token).get('/empresas/actual').expect(200);

    await como(dueno)
      .patch(`/usuarios/${creado.body.id}/password`)
      .send({ password: propia })
      .expect(204);
    const otra = (await login('local', propia)).body.token as string;
    await como(otra).get('/empresas/actual').expect(200);
  });

  it('quien se registra solo no tiene que cambiarla', async () => {
    const me = await como(dueno).get('/auth/me').expect(200);
    expect(me.body.passwordInicial).toBe(false);
  });
});
