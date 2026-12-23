import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { hash } from 'bcrypt';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { CorreoService } from './../src/correo/correo.service.js';
import { cargarPlanes } from './../src/planes/cargar-planes.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { borrarEmpresas } from './borrar-empresas.js';
import { borrarUsuarios } from './borrar-usuarios.js';
import { verificarCorreo } from './verificar-correo.js';

describe('Mi plan y pedido de un plan superior (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@mi-plan-e2e.test';
  const SUFIJO = ' mi-plan-e2e';
  const password = 'Segura123';

  let dueno: string;
  let negocioId: string;

  const servidor = () => request(app.getHttpServer());
  const como = (token: string) => ({
    get: (url: string) =>
      servidor().get(`/api${url}`).set('Authorization', `Bearer ${token}`),
    post: (url: string) =>
      servidor().post(`/api${url}`).set('Authorization', `Bearer ${token}`),
    put: (url: string) =>
      servidor().put(`/api${url}`).set('Authorization', `Bearer ${token}`),
    delete: (url: string) =>
      servidor().delete(`/api${url}`).set('Authorization', `Bearer ${token}`),
  });
  const ingresar = async (email: string) =>
    (
      await servidor()
        .post('/api/auth/login')
        .send({ email, password })
        .expect(200)
    ).body.token as string;
  const registrar = async (nombre: string) => {
    const email = `${nombre}${DOMINIO}`;
    await servidor()
      .post('/api/auth/registro')
      .send({ nombre, email, password })
      .expect(201);
    await verificarCorreo(prisma, email);
    return ingresar(email);
  };
  const cambiarPlan = (codigo: string) =>
    prisma.suscripcion.update({
      where: { negocioId },
      data: { plan: { connect: { codigo } } },
    });
  const limpiar = async () => {
    await borrarUsuarios(prisma, { email: { endsWith: DOMINIO } });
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
    dueno = await registrar('dueno');
    const res = await como(dueno)
      .post('/empresas')
      .send({ nombre: `Kiosco${SUFIJO}`, plan: 'BASICO' })
      .expect(201);
    negocioId = res.body.id;
  });

  afterEach(() => vi.restoreAllMocks());

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  it('muestra el plan, su estado y el uso sobre el total', async () => {
    const res = await como(dueno).get('/plan').expect(200);
    expect(res.body).toMatchObject({
      estado: 'ACTIVA',
      venceEn: null,
      plan: { codigo: 'BASICO', nombre: 'Básico' },
      solicitud: null,
      uso: {
        usuarios: { usados: 1, maximo: 1 },
        sucursales: { usados: 1, maximo: 1 },
      },
    });
    expect(res.body.plan).toHaveProperty('precioMensual');
  });

  it('pide un plan superior, avisa a StockAI y se puede cancelar', async () => {
    await prisma.adminPlataforma.create({
      data: {
        email: `admin${DOMINIO}`,
        nombre: 'Equipo StockAI',
        passwordHash: await hash(password, 4),
      },
    });
    const enviar = vi
      .spyOn(app.get(CorreoService), 'enviar')
      .mockResolvedValue(undefined);

    let res = await como(dueno)
      .put('/plan/solicitud')
      .send({ plan: 'intermedio' })
      .expect(200);
    expect(res.body.solicitud).toMatchObject({
      plan: { codigo: 'INTERMEDIO' },
      solicitadoEn: expect.any(String),
    });
    // El plan vigente no cambia hasta que StockAI lo activa.
    expect(res.body.plan.codigo).toBe('BASICO');
    expect(enviar).toHaveBeenCalledWith(
      expect.objectContaining({
        para: `admin${DOMINIO}`,
        asunto: `Kiosco${SUFIJO} pidió el plan Intermedio`,
      }),
    );

    await como(dueno)
      .put('/plan/solicitud')
      .send({ plan: 'INTERMEDIO' })
      .expect(409);
    // Otro plan superior reemplaza el pedido.
    res = await como(dueno)
      .put('/plan/solicitud')
      .send({ plan: 'COMPLETO' })
      .expect(200);
    expect(res.body.solicitud.plan.codigo).toBe('COMPLETO');

    res = await como(dueno).delete('/plan/solicitud').expect(200);
    expect(res.body.solicitud).toBeNull();
    await como(dueno).delete('/plan/solicitud').expect(409);
  });

  it('solo acepta planes superiores al actual', async () => {
    await cambiarPlan('INTERMEDIO');
    await como(dueno)
      .put('/plan/solicitud')
      .send({ plan: 'INTERMEDIO' })
      .expect(409);
    const res = await como(dueno)
      .put('/plan/solicitud')
      .send({ plan: 'BASICO' })
      .expect(400);
    expect(res.body.message).toContain('solo se puede pedir un plan superior');
    await como(dueno)
      .put('/plan/solicitud')
      .send({ plan: 'PREMIUM' })
      .expect(400);
  });

  it('al activarse, los límites nuevos rigen sin volver a iniciar sesión', async () => {
    await como(dueno)
      .put('/plan/solicitud')
      .send({ plan: 'COMPLETO' })
      .expect(200);
    await cambiarPlan('COMPLETO');
    const res = await como(dueno).get('/plan').expect(200);
    expect(res.body.uso.sucursales.maximo).toBeNull();
    await como(dueno).post('/sucursales').send({ nombre: 'Norte' }).expect(201);
  });

  it('los demás usuarios no ven el plan ni lo cambian', async () => {
    await cambiarPlan('COMPLETO');
    const rol = await prisma.rol.findFirstOrThrow({
      where: { negocioId, clave: 'ADMINISTRADOR' },
    });
    await como(dueno)
      .post('/usuarios')
      .send({
        nombre: 'Admin',
        email: `admin-empresa${DOMINIO}`,
        password,
        rolId: rol.id,
      })
      .expect(201);
    await prisma.usuario.update({
      where: { email: `admin-empresa${DOMINIO}` },
      data: { passwordInicial: false },
    });
    const admin = await ingresar(`admin-empresa${DOMINIO}`);
    await como(admin).get('/plan').expect(403);
    await como(admin)
      .put('/plan/solicitud')
      .send({ plan: 'COMPLETO' })
      .expect(403);
  });
});
