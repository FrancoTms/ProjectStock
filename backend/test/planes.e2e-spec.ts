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

describe('Catálogo de planes (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@planes-e2e.test';
  const email = `ana${DOMINIO}`;
  const password = 'Segura123';
  const NOMBRE = 'Kiosco planes-e2e';

  const servidor = () => request(app.getHttpServer());
  const registrar = (datos: object = {}) =>
    servidor()
      .post('/api/auth/registro')
      .send({ nombre: 'Ana', email, password, ...datos });
  const ingresar = async (): Promise<string> =>
    (await servidor().post('/api/auth/login').send({ email, password })).body
      .token;
  const verElegido = (token: string) =>
    servidor()
      .get('/api/planes/elegido')
      .set('Authorization', `Bearer ${token}`);
  const elegir = (token: string, plan: unknown) =>
    servidor()
      .put('/api/planes/elegido')
      .set('Authorization', `Bearer ${token}`)
      .send({ plan });
  const limpiar = async () => {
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

  beforeEach(limpiar);

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  it('muestra los tres planes sin iniciar sesión, en orden', async () => {
    const res = await servidor().get('/api/planes').expect(200);
    // Los tests del panel, que corren en paralelo, ofrecen un plan de prueba.
    const planes = res.body.filter(
      (p: { codigo: string }) => !p.codigo.endsWith('_E2E'),
    );

    expect(planes.map((p: { codigo: string }) => p.codigo)).toEqual([
      'BASICO',
      'INTERMEDIO',
      'COMPLETO',
    ]);
    for (const plan of planes) {
      expect(plan).toEqual({
        codigo: expect.any(String),
        nombre: expect.any(String),
        descripcion: expect.any(String),
        precioMensual: null,
        usuariosDescripcion: expect.any(String),
        caracteristicas: expect.arrayContaining([
          { titulo: 'Sucursales', valor: expect.any(String) },
        ]),
        orden: expect.any(Number),
      });
    }
    // Todas las columnas de la comparación tienen las mismas filas.
    const titulos = planes.map((p: { caracteristicas: { titulo: string }[] }) =>
      p.caracteristicas.map((c) => c.titulo),
    );
    expect(titulos[1]).toEqual(titulos[0]);
    expect(titulos[2]).toEqual(titulos[0]);
  });

  it('lee precios y límites de la base, no del código', async () => {
    await prisma.plan.update({
      where: { codigo: 'BASICO' },
      data: { precioMensual: '15000' },
    });
    try {
      const res = await servidor().get('/api/planes').expect(200);
      expect(res.body[0].precioMensual).toBe('15000');
      // El seed no pisa un cambio hecho en la base.
      await cargarPlanes(prisma);
      const plan = await prisma.plan.findUniqueOrThrow({
        where: { codigo: 'BASICO' },
      });
      expect(plan.precioMensual?.toString()).toBe('15000');

      // Una empresa nueva empieza pagando el precio de ese momento (HU-01-45).
      await registrar().expect(201);
      await verificarCorreo(prisma, email);
      const empresa = await servidor()
        .post('/api/empresas')
        .set('Authorization', `Bearer ${await ingresar()}`)
        .send({ nombre: NOMBRE, plan: 'BASICO' })
        .expect(201);
      const suscripcion = await prisma.suscripcion.findUniqueOrThrow({
        where: { negocioId: empresa.body.id },
      });
      expect(suscripcion.precioMensual?.toString()).toBe('15000');
    } finally {
      await prisma.plan.update({
        where: { codigo: 'BASICO' },
        data: { precioMensual: null },
      });
    }
  });

  it('conserva el plan elegido al registrarse', async () => {
    await registrar({ plan: ' intermedio ' }).expect(201);
    const res = await verElegido(await ingresar()).expect(200);
    expect(res.body).toEqual({
      plan: { codigo: 'INTERMEDIO', nombre: 'Intermedio' },
    });
  });

  it('sin plan en el registro, queda pendiente de elegir', async () => {
    await registrar().expect(201);
    const token = await ingresar();
    expect((await verElegido(token).expect(200)).body).toEqual({ plan: null });

    const res = await elegir(token, 'COMPLETO').expect(200);
    expect(res.body.plan.codigo).toBe('COMPLETO');
  });

  it('rechaza un plan que no existe y no crea la cuenta', async () => {
    const res = await registrar({ plan: 'PREMIUM' }).expect(400);
    expect(res.body.message).toBe('Ese plan no existe');
    expect(await prisma.usuario.count({ where: { email } })).toBe(0);
  });

  it('no deja elegir un plan inexistente ni sin sesión', async () => {
    await registrar().expect(201);
    const token = await ingresar();
    await elegir(token, 'PREMIUM').expect(400);
    await elegir(token, '').expect(400);
    await servidor()
      .put('/api/planes/elegido')
      .send({ plan: 'BASICO' })
      .expect(401);
  });

  it('no deja cambiar el plan si ya tiene empresa', async () => {
    await registrar().expect(201);
    const token = await ingresar();
    const negocio = await prisma.negocio.create({
      data: { nombre: 'Negocio de prueba planes' },
    });
    try {
      await prisma.usuario.update({
        where: { email },
        data: { negocioId: negocio.id },
      });
      await elegir(token, 'BASICO').expect(409);
    } finally {
      await limpiar();
      await prisma.negocio.delete({ where: { id: negocio.id } });
    }
  });
});
