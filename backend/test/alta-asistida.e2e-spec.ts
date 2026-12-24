import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { hash } from 'bcrypt';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { type Correo, CorreoService } from './../src/correo/correo.service.js';
import { cargarPlanes } from './../src/planes/cargar-planes.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { borrarEmpresas } from './borrar-empresas.js';
import { borrarUsuarios } from './borrar-usuarios.js';
import { verificarCorreo } from './verificar-correo.js';

describe('Alta asistida de empresas (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let panel: string;
  const enviar = vi.fn<(correo: Correo) => Promise<void>>();

  const DOMINIO = '@alta-asistida-e2e.test';
  const SUFIJO = ' alta-asistida-e2e';
  const password = 'Segura123';
  const NOMBRE = `Ferretería${SUFIJO}`;
  const DUENO = `dueno${DOMINIO}`;

  const servidor = () => request(app.getHttpServer());
  const como = (token: string) => ({
    get: (url: string) =>
      servidor().get(url).set('Authorization', `Bearer ${token}`),
    post: (url: string) =>
      servidor().post(url).set('Authorization', `Bearer ${token}`),
    put: (url: string) =>
      servidor().put(url).set('Authorization', `Bearer ${token}`),
  });
  const alta = (cambios: object = {}) =>
    como(panel)
      .post('/api/plataforma/empresas')
      .send({
        nombre: NOMBRE,
        plan: 'COMPLETO',
        email: DUENO,
        sucursales: [
          { nombre: 'Centro', direccion: 'San Martín 100' },
          { nombre: 'Norte' },
        ],
        ...cambios,
      });
  const reenviar = (id: string, email = DUENO) =>
    como(panel)
      .post(`/api/plataforma/empresas/${id}/invitacion-dueno`)
      .send({ email });
  const detalle = async (id: string) =>
    (await como(panel).get(`/api/plataforma/empresas/${id}`).expect(200)).body;
  const ultimoEnlace = () =>
    /\/invitacion#(\S+)/.exec(enviar.mock.calls.at(-1)![0].texto)![1];
  const aceptarConCuentaNueva = (token: string) =>
    servidor()
      .post('/api/invitaciones/aceptacion/cuenta-nueva')
      .send({ token, nombre: 'Ana', password });
  const registrar = async (email: string) => {
    await servidor()
      .post('/api/auth/registro')
      .send({ nombre: 'Ana', email, password })
      .expect(201);
    const res = await servidor()
      .post('/api/auth/login')
      .send({ email, password })
      .expect(200);
    enviar.mockClear(); // el de verificación del registro
    return res.body.token as string;
  };
  const cantidadDeEmpresas = () =>
    prisma.negocio.count({ where: { nombre: { endsWith: SUFIJO } } });
  const limpiar = async () => {
    await borrarUsuarios(prisma, { email: { endsWith: DOMINIO } });
    const deTest = { negocio: { nombre: { endsWith: SUFIJO } } };
    const invitaciones = await prisma.invitacion.findMany({
      where: deTest,
      select: { id: true },
    });
    await prisma.invitacion.deleteMany({
      where: { id: { in: invitaciones.map(({ id }) => id) } },
    });
    await borrarEmpresas(prisma, deTest.negocio);
    await prisma.adminPlataforma.deleteMany({
      where: { email: { endsWith: DOMINIO } },
    });
  };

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
    await cargarPlanes(prisma);
  });

  beforeEach(async () => {
    enviar.mockReset();
    enviar.mockResolvedValue();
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
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  it('crea la empresa configurada, pendiente, e invita al dueño', async () => {
    const { body } = await alta({ email: ` Dueno${DOMINIO} ` }).expect(201);
    expect(body).toMatchObject({
      nombre: NOMBRE,
      estado: 'PENDIENTE',
      plan: { codigo: 'COMPLETO' },
      planSolicitado: null,
      usuarios: 0,
      sucursales: 2,
      dueno: null,
      invitacionDueno: { email: DUENO },
      correoEnviado: true,
    });
    expect(body.historial).toMatchObject([
      {
        tipo: 'ALTA',
        responsable: 'Equipo StockAI',
        planNuevo: { codigo: 'COMPLETO' },
      },
    ]);
    const creada = await prisma.negocio.findUniqueOrThrow({
      where: { id: body.id },
      select: {
        roles: { select: { clave: true } },
        sucursales: {
          select: { nombre: true, direccion: true, esPrincipal: true },
          orderBy: { nombre: 'asc' },
        },
      },
    });
    expect(creada.roles.map((rol) => rol.clave).sort()).toEqual([
      'ADMINISTRADOR',
      'DUENO',
      'EMPLEADO',
      'ENCARGADO',
    ]);
    expect(creada.sucursales).toEqual([
      { nombre: 'Centro', direccion: 'San Martín 100', esPrincipal: true },
      { nombre: 'Norte', direccion: null, esPrincipal: false },
    ]);

    expect(enviar).toHaveBeenCalledTimes(1);
    expect(enviar.mock.calls[0][0]).toMatchObject({ para: DUENO });
    // La respuesta no lleva el enlace.
    expect(JSON.stringify(body)).not.toContain(ultimoEnlace());

    const { body: pendientes } = await como(panel)
      .get('/api/plataforma/empresas')
      .query({ estado: 'PENDIENTE', buscar: SUFIJO.trim() })
      .expect(200);
    expect(pendientes).toMatchObject([{ id: body.id }]);
  });

  it.each(['BASICO', 'INTERMEDIO', 'COMPLETO'])(
    'con el plan %s, el dueño acepta y entra directo a su empresa',
    async (plan) => {
      const { body: empresa } = await alta({
        plan,
        sucursales: [{ nombre: 'Centro' }],
      }).expect(201);
      const token = ultimoEnlace();
      const consulta = await servidor()
        .post('/api/invitaciones/consulta')
        .send({ token })
        .expect(200);
      expect(consulta.body).toMatchObject({
        empresa: NOMBRE,
        email: DUENO,
        rol: { nombre: 'Dueño' },
        tieneCuenta: false,
      });

      const res = await aceptarConCuentaNueva(token).expect(201);
      const dueno = como(res.body.token);
      const { body: actual } = await dueno
        .get('/api/empresas/actual')
        .expect(200);
      expect(actual.empresa).toMatchObject({
        id: empresa.id,
        suscripcion: { plan: { codigo: plan }, planSolicitado: null },
      });
      const { body: mios } = await dueno.get('/api/permisos/mios').expect(200);
      expect(mios.rol.clave).toBe('DUENO');
      await dueno.get('/api/sucursales').expect(200);
      await dueno
        .post('/api/empresas')
        .send({ nombre: `Otra${SUFIJO}`, plan: 'BASICO' })
        .expect(409);

      const activada = await detalle(empresa.id);
      expect(activada).toMatchObject({
        estado: 'ACTIVO',
        dueno: { email: DUENO },
        invitacionDueno: null,
        usuarios: 1,
      });
      expect(activada.historial.map((e: { tipo: string }) => e.tipo)).toEqual(
        expect.arrayContaining(['ALTA', 'ACTIVACION']),
      );
      // El enlace es de un solo uso.
      await aceptarConCuentaNueva(token).expect(410);
    },
  );

  it('acepta con la cuenta que ya tenía sin empresa, aunque no la haya verificado', async () => {
    const sesion = await registrar(DUENO);
    const { body } = await alta().expect(201);
    await como(sesion)
      .post('/api/invitaciones/aceptacion')
      .send({ token: ultimoEnlace() })
      .expect(204);
    await como(sesion).get('/api/sucursales').expect(200);
    expect((await detalle(body.id)).estado).toBe('ACTIVO');
  });

  it('si el correo ya es de otra empresa, lo informa y no crea nada', async () => {
    const sesion = await registrar(DUENO);
    await verificarCorreo(prisma, DUENO);
    await como(sesion)
      .post('/api/empresas')
      .send({ nombre: `Kiosco${SUFIJO}`, plan: 'BASICO' })
      .expect(201);
    const { body } = await alta().expect(409);
    expect(body.message).toBe('Ese correo ya pertenece a otra empresa');
    expect(await cantidadDeEmpresas()).toBe(1);
    expect(enviar).not.toHaveBeenCalled();
  });

  it('no invita al mismo dueño en dos altas pendientes', async () => {
    await alta().expect(201);
    const { body } = await alta({ nombre: `Otra${SUFIJO}` }).expect(409);
    expect(body.message).toContain(NOMBRE);
    expect(await cantidadDeEmpresas()).toBe(1);
  });

  it('solo permite las sucursales del plan y valida los datos', async () => {
    const { body } = await alta({ plan: 'BASICO' }).expect(400);
    expect(body.message).toBe('El plan Básico permite hasta 1 sucursal');
    const invalidos = [
      { sucursales: [] },
      { sucursales: [{ nombre: ' ' }] },
      { sucursales: [{ nombre: 'Centro' }, { nombre: 'céntro' }] },
      { nombre: ' ' },
      { email: 'no-es-un-correo' },
      { plan: 'PREMIUM' },
      { estado: 'ACTIVO' },
    ];
    for (const cambios of invalidos) await alta(cambios).expect(400);
    expect(await cantidadDeEmpresas()).toBe(0);
    expect(enviar).not.toHaveBeenCalled();
  });

  it('reenvía la invitación y puede corregir el correo', async () => {
    const { body } = await alta({ email: `mal${DOMINIO}` }).expect(201);
    const primero = ultimoEnlace();
    // Ya vencida: se puede mandar otra.
    await prisma.invitacion.updateMany({
      where: { negocioId: body.id },
      data: { expiraEn: new Date(0) },
    });
    const res = await reenviar(body.id).expect(201);
    expect(res.body).toMatchObject({
      invitacionDueno: { email: DUENO },
      correoEnviado: true,
    });
    expect(res.body.historial).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          tipo: 'INVITACION',
          motivo: DUENO,
          responsable: 'Equipo StockAI',
        }),
      ]),
    );
    expect(enviar.mock.calls.at(-1)![0].para).toBe(DUENO);
    await aceptarConCuentaNueva(primero).expect(410);

    await aceptarConCuentaNueva(ultimoEnlace()).expect(201);
    await reenviar(body.id, `otro${DOMINIO}`).expect(409);
  });

  it('si el correo no sale, la empresa queda creada y se puede reenviar', async () => {
    enviar.mockRejectedValueOnce(new Error('SMTP caído'));
    const { body } = await alta().expect(201);
    expect(body).toMatchObject({ estado: 'PENDIENTE', correoEnviado: false });
    const res = await reenviar(body.id).expect(201);
    expect(res.body.correoEnviado).toBe(true);
  });

  it('aceptar y reenviar a la vez no deja la empresa a medias', async () => {
    const { body } = await alta().expect(201);
    const [aceptacion, reenvio] = await Promise.all([
      aceptarConCuentaNueva(ultimoEnlace()),
      reenviar(body.id),
    ]);
    const { estado, dueno } = await detalle(body.id);
    if (aceptacion.status === 201) {
      expect(reenvio.status).toBe(409);
      expect(estado).toBe('ACTIVO');
      expect(dueno.email).toBe(DUENO);
    } else {
      expect([aceptacion.status, reenvio.status]).toEqual([410, 201]);
      expect(estado).toBe('PENDIENTE');
    }
  });

  it('mientras está pendiente no se suspende ni se reactiva', async () => {
    const { body } = await alta().expect(201);
    const res = await como(panel)
      .post(`/api/plataforma/empresas/${body.id}/suspension`)
      .send({ motivo: 'Falta de pago' })
      .expect(409);
    expect(res.body.message).toContain('pendiente de activación');
  });

  it('solo lo usa el equipo de StockAI', async () => {
    const sesion = await registrar(DUENO);
    await como(sesion).post('/api/plataforma/empresas').send({}).expect(401);
    await servidor().post('/api/plataforma/empresas').send({}).expect(401);
    await reenviar('00000000-0000-0000-0000-000000000000').expect(404);
  });
});
