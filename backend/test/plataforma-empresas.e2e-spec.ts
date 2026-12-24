import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { hash } from 'bcrypt';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { cargarPlanes } from './../src/planes/cargar-planes.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { borrarEmpresas } from './borrar-empresas.js';
import { borrarUsuarios } from './borrar-usuarios.js';
import { verificarCorreo } from './verificar-correo.js';

describe('Gestión de empresas desde el panel (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@plataforma-empresas-e2e.test';
  const SUFIJO = ' plataforma-empresas-e2e';
  const password = 'Segura123';

  let panel: string;
  let dueno: string;
  let negocioId: string;

  const servidor = () => request(app.getHttpServer());
  const como = (token: string) => ({
    get: (url: string) =>
      servidor().get(url).set('Authorization', `Bearer ${token}`),
    post: (url: string) =>
      servidor().post(url).set('Authorization', `Bearer ${token}`),
    put: (url: string) =>
      servidor().put(url).set('Authorization', `Bearer ${token}`),
    delete: (url: string) =>
      servidor().delete(url).set('Authorization', `Bearer ${token}`),
  });
  const registrar = async (nombre: string) => {
    const email = `${nombre}${DOMINIO}`;
    await servidor()
      .post('/api/auth/registro')
      .send({ nombre, email, password })
      .expect(201);
    await verificarCorreo(prisma, email);
    const res = await servidor()
      .post('/api/auth/login')
      .send({ email, password })
      .expect(200);
    return res.body.token as string;
  };
  const crearEmpresa = async (token: string, nombre: string, plan: string) => {
    const res = await como(token)
      .post('/api/empresas')
      .send({ nombre: `${nombre}${SUFIJO}`, plan })
      .expect(201);
    return res.body.id as string;
  };
  const empresas = (filtros: Record<string, string> = {}) =>
    como(panel)
      .get('/api/plataforma/empresas')
      .query(filtros)
      .expect(200)
      .then((res) =>
        (res.body as { nombre: string }[]).filter((e) =>
          e.nombre.endsWith(SUFIJO),
        ),
      );
  const limpiar = async () => {
    await borrarUsuarios(prisma, { email: { endsWith: DOMINIO } });
    // Al borrar la empresa se borra su historial, que apunta al administrador.
    await borrarEmpresas(prisma, { nombre: { endsWith: SUFIJO } });
    await prisma.adminPlataforma.deleteMany({
      where: { email: { endsWith: DOMINIO } },
    });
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
    await prisma.adminPlataforma.create({
      data: {
        email: `admin${DOMINIO}`,
        nombre: 'Equipo StockAI',
        passwordHash: await hash(password, 12),
      },
    });
    const res = await servidor()
      .post('/api/plataforma/auth/login')
      .send({ email: `admin${DOMINIO}`, password })
      .expect(200);
    panel = res.body.token;
    dueno = await registrar('dueno');
    negocioId = await crearEmpresa(dueno, 'Ferretería', 'COMPLETO');
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  it('lista las empresas con su plan, usuarios y último acceso', async () => {
    await crearEmpresa(await registrar('otra'), 'Kiosco', 'BASICO');
    const lista = await empresas();
    expect(lista).toHaveLength(2);
    const ferreteria = lista.find((e) => e.nombre.startsWith('Ferretería'));
    expect(ferreteria).toMatchObject({
      id: negocioId,
      estado: 'ACTIVO',
      plan: { codigo: 'BASICO' },
      planSolicitado: { codigo: 'COMPLETO' },
      usuarios: 1,
    });
    expect(ferreteria).toHaveProperty('ultimoAcceso');
    expect(ferreteria).toHaveProperty('creadoEn');
    expect(ferreteria).not.toHaveProperty('logo');
  });

  it('busca por nombre o CUIT y filtra por estado y plan', async () => {
    const otra = await crearEmpresa(
      await registrar('otra'),
      'Kiosco',
      'BASICO',
    );
    await prisma.negocio.update({
      where: { id: otra },
      data: { cuit: '20-12345678-6', estado: 'SUSPENDIDO' },
    });
    expect(await empresas({ buscar: 'ferre' })).toHaveLength(1);
    expect((await empresas({ buscar: '12345678' }))[0]).toMatchObject({
      id: otra,
    });
    expect(await empresas({ estado: 'suspendido' })).toMatchObject([
      { id: otra },
    ]);
    expect(await empresas({ plan: 'COMPLETO' })).toHaveLength(0);
    expect(await empresas({ plan: 'BASICO', estado: 'ACTIVO' })).toMatchObject([
      { id: negocioId },
    ]);
    await como(panel).get('/api/plataforma/empresas?estado=OTRO').expect(400);
  });

  it('suspende y reactiva una empresa dejando registro', async () => {
    await como(panel)
      .post(`/api/plataforma/empresas/${negocioId}/suspension`)
      .send({ motivo: ' ' })
      .expect(400);
    let res = await como(panel)
      .post(`/api/plataforma/empresas/${negocioId}/suspension`)
      .send({ motivo: 'Falta de pago' })
      .expect(201);
    expect(res.body.estado).toBe('SUSPENDIDO');

    // Sus usuarios no operan, pero ven el estado y pueden cerrar sesión.
    res = await como(dueno).get('/api/sucursales').expect(403);
    expect(res.body).toMatchObject({ codigo: 'EMPRESA_SUSPENDIDA' });
    expect(res.body.message).toContain('Comunicate con StockAI');
    res = await como(dueno).get('/api/auth/me').expect(200);
    expect(res.body.estadoEmpresa).toBe('SUSPENDIDO');

    await como(panel)
      .post(`/api/plataforma/empresas/${negocioId}/suspension`)
      .send({ motivo: 'Otra vez' })
      .expect(409);

    res = await como(panel)
      .delete(`/api/plataforma/empresas/${negocioId}/suspension`)
      .expect(200);
    expect(res.body.estado).toBe('ACTIVO');
    await como(dueno).get('/api/sucursales').expect(200);
    await como(panel)
      .delete(`/api/plataforma/empresas/${negocioId}/suspension`)
      .expect(409);

    res = await como(panel)
      .get(`/api/plataforma/empresas/${negocioId}`)
      .expect(200);
    expect(res.body.historial).toMatchObject([
      { tipo: 'REACTIVACION', responsable: 'Equipo StockAI' },
      { tipo: 'SUSPENSION', motivo: 'Falta de pago' },
    ]);
    expect(res.body.dueno).toEqual({
      nombre: 'dueno',
      email: `dueno${DOMINIO}`,
    });
  });

  it('activa el plan solicitado y los límites nuevos rigen de inmediato', async () => {
    // Con Básico no puede sumar sucursales.
    await como(dueno)
      .post('/api/sucursales')
      .send({ nombre: 'Norte' })
      .expect(403);

    const res = await como(panel)
      .put(`/api/plataforma/empresas/${negocioId}/plan`)
      .send({ plan: 'completo' })
      .expect(200);
    expect(res.body).toMatchObject({
      plan: { codigo: 'COMPLETO' },
      planSolicitado: null,
    });
    expect(res.body.historial[0]).toMatchObject({
      tipo: 'CAMBIO_PLAN',
      planAnterior: { codigo: 'BASICO' },
      planNuevo: { codigo: 'COMPLETO' },
    });
    const { body } = await como(dueno).get('/api/avisos').expect(200);
    expect(body.avisos).toMatchObject([
      {
        titulo: 'Tu empresa ya tiene el plan Completo',
        ruta: '/plan',
        leido: false,
      },
    ]);
    await como(dueno)
      .post('/api/sucursales')
      .send({ nombre: 'Norte' })
      .expect(201);

    await como(panel)
      .put(`/api/plataforma/empresas/${negocioId}/plan`)
      .send({ plan: 'COMPLETO' })
      .expect(409);
    await como(panel)
      .put(`/api/plataforma/empresas/${negocioId}/plan`)
      .send({ plan: 'PREMIUM' })
      .expect(404);
  });

  it('solo lo usa el equipo de StockAI', async () => {
    await como(dueno).get('/api/plataforma/empresas').expect(401);
    await servidor().get('/api/plataforma/empresas').expect(401);
    await como(panel)
      .get('/api/plataforma/empresas/00000000-0000-0000-0000-000000000000')
      .expect(404);
    await como(panel).get('/api/plataforma/empresas/no-es-un-id').expect(400);
  });
});
