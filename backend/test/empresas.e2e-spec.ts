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

describe('Creación de empresa (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@empresas-e2e.test';
  const email = `ana${DOMINIO}`;
  const password = 'Segura123';
  const NOMBRE = 'Ferretería Ana e2e';

  const servidor = () => request(app.getHttpServer());
  const ingresar = async (): Promise<string> =>
    (
      await servidor()
        .post('/api/auth/login')
        .send({ email, password })
        .expect(200)
    ).body.token;
  const crear = (token: string, datos: object) =>
    servidor()
      .post('/api/empresas')
      .set('Authorization', `Bearer ${token}`)
      .send(datos);
  const actual = (token: string) =>
    servidor()
      .get('/api/empresas/actual')
      .set('Authorization', `Bearer ${token}`);
  const limpiar = async () => {
    // Primero los usuarios (el rol Dueño no se puede borrar mientras lo usen);
    // la empresa borra en cascada sucursales, roles y suscripción.
    await borrarUsuarios(prisma, { email: { endsWith: DOMINIO } });
    await borrarEmpresas(prisma, { nombre: NOMBRE });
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
      .send({ nombre: 'Ana', email, password })
      .expect(201);
    await verificarCorreo(prisma, email);
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  it('pide estar autenticado', async () => {
    await servidor()
      .post('/api/empresas')
      .send({ nombre: NOMBRE, plan: 'BASICO' })
      .expect(401);
  });

  it('sin empresa, actual responde null', async () => {
    const res = await actual(await ingresar()).expect(200);
    expect(res.body).toEqual({ empresa: null });
  });

  it('crea empresa, sucursal principal y rol Dueño, y asocia al usuario', async () => {
    const token = await ingresar();
    const res = await crear(token, { nombre: `  ${NOMBRE} `, plan: 'basico' });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: expect.any(String),
      nombre: NOMBRE,
      // Preferencias iniciales (HU-01-19).
      moneda: 'ARS',
      zonaHoraria: 'America/Argentina/Buenos_Aires',
      stockNegativo: 'NO_PERMITIR',
      diasAvisoVencimiento: 30,
      suscripcion: {
        plan: { codigo: 'BASICO', nombre: 'Básico' },
        planSolicitado: null,
        vencimiento: {
          situacion: 'AL_DIA',
          venceEn: null,
          graciaHasta: null,
          dias: null,
        },
      },
    });

    const usuario = await prisma.usuario.findUniqueOrThrow({
      where: { email },
      include: { rol: true, sucursales: { include: { sucursal: true } } },
    });
    expect(usuario.negocioId).toBe(res.body.id);
    expect(usuario.rol).toMatchObject({ nombre: 'Dueño', esSistema: true });
    expect(usuario.sucursales).toHaveLength(1);
    expect(usuario.sucursales[0].sucursal).toMatchObject({
      negocioId: res.body.id,
      esPrincipal: true,
    });

    // La sesión ya refleja la empresa.
    const me = await servidor()
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(me.body.negocioId).toBe(res.body.id);
    expect((await actual(token).expect(200)).body.empresa.id).toBe(res.body.id);
  });

  it('con un plan superior arranca en Básico y deja el elegido solicitado', async () => {
    const res = await crear(await ingresar(), {
      nombre: NOMBRE,
      plan: 'COMPLETO',
    }).expect(201);

    expect(res.body.suscripcion).toEqual({
      plan: { codigo: 'BASICO', nombre: 'Básico' },
      planSolicitado: { codigo: 'COMPLETO', nombre: 'Completo' },
      vencimiento: expect.objectContaining({ situacion: 'AL_DIA' }),
    });
  });

  it('sin nombre o con un plan inválido no crea nada', async () => {
    const token = await ingresar();
    await crear(token, { nombre: '   ', plan: 'BASICO' }).expect(400);
    await crear(token, { plan: 'BASICO' }).expect(400);
    await crear(token, { nombre: NOMBRE }).expect(400);
    const res = await crear(token, { nombre: NOMBRE, plan: 'PREMIUM' }).expect(
      400,
    );
    expect(res.body.message).toBe('Ese plan no existe');

    expect(await prisma.negocio.count({ where: { nombre: NOMBRE } })).toBe(0);
    const usuario = await prisma.usuario.findUniqueOrThrow({
      where: { email },
    });
    expect(usuario.negocioId).toBeNull();
  });

  it('un usuario con empresa no puede crear otra', async () => {
    const token = await ingresar();
    await crear(token, { nombre: NOMBRE, plan: 'BASICO' }).expect(201);
    const res = await crear(token, {
      nombre: 'Otra empresa e2e',
      plan: 'BASICO',
    }).expect(409);
    expect(res.body.message).toMatch(/no podés crear otra/);
    expect(
      await prisma.negocio.count({ where: { nombre: 'Otra empresa e2e' } }),
    ).toBe(0);
  });

  it('con dos pedidos a la vez se crea una sola empresa', async () => {
    const token = await ingresar();
    const respuestas = await Promise.all(
      [1, 2, 3].map(() => crear(token, { nombre: NOMBRE, plan: 'BASICO' })),
    );
    const estados = respuestas.map((r) => r.status).sort((a, b) => a - b);
    expect(estados).toEqual([201, 409, 409]);
    expect(await prisma.negocio.count({ where: { nombre: NOMBRE } })).toBe(1);
  });
});
