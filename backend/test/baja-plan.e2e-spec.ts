import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { hash } from 'bcrypt';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { BajaPlanService } from './../src/planes/baja-plan.service.js';
import { cargarPlanes } from './../src/planes/cargar-planes.js';
import { inicioDelMesSiguiente } from './../src/planes/inicio-de-mes.js';
import { EmpresasPlataformaService } from './../src/plataforma/empresas/empresas-plataforma.service.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { AccesoSucursalesService } from './../src/sucursales/acceso-sucursales.service.js';
import { borrarEmpresas } from './borrar-empresas.js';
import { borrarUsuarios } from './borrar-usuarios.js';
import { verificarCorreo } from './verificar-correo.js';

describe('Cambio a un plan inferior (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@baja-plan-e2e.test';
  const SUFIJO = ' baja-plan-e2e';
  const password = 'Segura123';

  let dueno: string;
  let negocioId: string;
  let roles: Record<string, string>;
  let ids: Record<string, string>;
  let norte: string;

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
  const email = (nombre: string) => `${nombre}${DOMINIO}`;
  const login = (nombre: string) =>
    servidor()
      .post('/api/auth/login')
      .send({ email: email(nombre), password });
  const cambiarPlan = (codigo: string) =>
    prisma.suscripcion.update({
      where: { negocioId },
      data: { plan: { connect: { codigo } } },
    });
  const crearUsuario = async (nombre: string, clave: string) => {
    const res = await como(dueno)
      .post('/usuarios')
      .send({ nombre, email: email(nombre), password, rolId: roles[clave] })
      .expect(201);
    await prisma.usuario.update({
      where: { id: res.body.id },
      data: { passwordInicial: false },
    });
    return res.body.id as string;
  };
  const usuario = (id: string) =>
    prisma.usuario.findUniqueOrThrow({
      where: { id },
      include: { rol: true, sucursales: true },
    });
  const vencer = () =>
    prisma.suscripcion.update({
      where: { negocioId },
      data: { bajaAplicaEn: new Date(Date.now() - 1000) },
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

  // Empresa en Completo con un administrador, un encargado, un empleado y una
  // segunda sucursal.
  beforeEach(async () => {
    await limpiar();
    await servidor()
      .post('/api/auth/registro')
      .send({ nombre: 'Dueño', email: email('dueno'), password })
      .expect(201);
    await verificarCorreo(prisma, email('dueno'));
    dueno = (await login('dueno').expect(200)).body.token;
    const res = await como(dueno)
      .post('/empresas')
      .send({ nombre: `Kiosco${SUFIJO}`, plan: 'BASICO' })
      .expect(201);
    negocioId = res.body.id;
    await cambiarPlan('COMPLETO');
    roles = Object.fromEntries(
      (await prisma.rol.findMany({ where: { negocioId } })).map((r) => [
        r.clave,
        r.id,
      ]),
    );
    ids = {
      admin: await crearUsuario('admin', 'ADMINISTRADOR'),
      encargado: await crearUsuario('encargado', 'ENCARGADO'),
      empleado: await crearUsuario('empleado', 'EMPLEADO'),
    };
    norte = (
      await como(dueno)
        .post('/sucursales')
        .send({ nombre: 'Norte' })
        .expect(201)
    ).body.id;
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  it('muestra lo que se pierde antes de confirmar', async () => {
    const res = await como(dueno).get('/plan/baja?plan=intermedio').expect(200);
    expect(res.body).toMatchObject({
      plan: { codigo: 'INTERMEDIO' },
      cuentaCompartida: true,
      usuarios: { lugar: 1, lugarAdministradores: 0 },
      sucursales: {
        principal: { esPrincipal: true },
        otras: [{ id: norte, nombre: 'Norte' }],
        lugar: 0,
      },
    });
    expect(res.body.usuarios.lista).toHaveLength(3);
    expect(res.body.funcionesQuePierde).toContain(
      'una cuenta propia para cada empleado',
    );
    expect(new Date(res.body.aplicaEn).toISOString()).toBe(
      inicioDelMesSiguiente('America/Argentina/Buenos_Aires').toISOString(),
    );
    await como(dueno).get('/plan/baja?plan=COMPLETO').expect(400);
  });

  it('con el período pagado ya terminado, la baja se aplica al confirmar', async () => {
    await prisma.suscripcion.update({
      where: { negocioId },
      data: { venceEn: new Date(Date.now() - 1000) },
    });
    let res = await como(dueno).get('/plan/baja?plan=INTERMEDIO').expect(200);
    expect(res.body.aplicaEn).toBeNull();
    res = await como(dueno)
      .put('/plan/baja')
      .send({ plan: 'INTERMEDIO', usuarios: [ids.empleado] })
      .expect(200);
    expect(res.body).toMatchObject({
      plan: { codigo: 'INTERMEDIO' },
      baja: null,
    });
    expect((await usuario(ids.admin)).activo).toBe(false);
  });

  it('valida lo que se conserva según el plan nuevo', async () => {
    const baja = (datos: object) =>
      como(dueno)
        .put('/plan/baja')
        .send({ plan: 'INTERMEDIO', ...datos });
    let res = await baja({ usuarios: [ids.encargado, ids.empleado] }).expect(
      400,
    );
    expect(res.body.message).toContain('1 cuenta además de la tuya');
    res = await baja({ usuarios: [ids.admin] }).expect(400);
    expect(res.body.message).toContain('el único administrador sos vos');
    res = await baja({ sucursales: [norte] }).expect(400);
    expect(res.body.message).toContain('solo la sucursal principal');
    await como(dueno)
      .put('/plan/baja')
      .send({ plan: 'BASICO', usuarios: [ids.empleado] })
      .expect(400);
  });

  it('se programa para fin del período y se puede cancelar', async () => {
    let res = await como(dueno)
      .put('/plan/baja')
      .send({ plan: 'INTERMEDIO', usuarios: [ids.encargado] })
      .expect(200);
    expect(res.body).toMatchObject({
      plan: { codigo: 'COMPLETO' },
      baja: { plan: { codigo: 'INTERMEDIO' }, cuentasQueSeConservan: 1 },
    });
    // Hasta la fecha no cambia nada.
    expect(await app.get(BajaPlanService).aplicarVencidas()).toBe(0);
    expect((await usuario(ids.admin)).activo).toBe(true);

    res = await como(dueno).delete('/plan/baja').expect(200);
    expect(res.body.baja).toBeNull();
    await como(dueno).delete('/plan/baja').expect(409);
  });

  it('al aplicarse desactiva cuentas, adapta la que queda y limita sucursales', async () => {
    await como(dueno)
      .put('/plan/baja')
      .send({ plan: 'INTERMEDIO', usuarios: [ids.encargado] })
      .expect(200);
    await vencer();
    expect(await app.get(BajaPlanService).aplicarVencidas()).toBe(1);

    const res = await como(dueno).get('/plan').expect(200);
    expect(res.body).toMatchObject({
      plan: { codigo: 'INTERMEDIO' },
      baja: null,
      uso: {
        usuarios: { usados: 2, maximo: 2 },
        sucursales: { usados: 1, maximo: 1 },
      },
    });

    for (const nombre of ['admin', 'empleado']) {
      const u = await usuario(ids[nombre]);
      expect(u).toMatchObject({ activo: false, desactivadoPorPlan: true });
      await login(nombre).expect(403);
    }
    // El encargado pasa a ser la cuenta compartida, con el rol Empleado y la
    // sucursal principal.
    const encargado = await usuario(ids.encargado);
    expect(encargado).toMatchObject({ activo: true, esCompartida: true });
    expect(encargado.rol?.clave).toBe('EMPLEADO');
    const principal = await prisma.sucursal.findFirstOrThrow({
      where: { negocioId, esPrincipal: true },
    });
    expect(encargado.sucursales.map((s) => s.sucursalId)).toContain(
      principal.id,
    );
    await login('encargado').expect(200);

    // Norte queda para consultar, no para operar.
    const lista = await como(dueno).get('/sucursales').expect(200);
    expect(
      lista.body.sucursales.find((s: { id: string }) => s.id === norte),
    ).toMatchObject({ activa: true, soloConsulta: true });
    await como(dueno)
      .put('/sucursales/activa')
      .send({ sucursalId: norte })
      .expect(200);
    const duenoId = (
      await prisma.usuario.findUniqueOrThrow({
        where: { email: email('dueno') },
      })
    ).id;
    await expect(
      app.get(AccesoSucursalesService).paraOperar(duenoId),
    ).rejects.toMatchObject({
      response: { codigo: 'SUCURSAL_SOLO_CONSULTA' },
    });

    const eventos = await prisma.eventoEmpresa.findMany({
      where: { negocioId },
    });
    expect(eventos).toMatchObject([{ tipo: 'CAMBIO_PLAN', adminId: null }]);
    const { body } = await como(dueno).get('/avisos').expect(200);
    expect(body.avisos).toMatchObject([
      { titulo: 'Tu empresa ya tiene el plan Intermedio', ruta: '/plan' },
    ]);
  });

  it('al volver a un plan superior recupera lo desactivado', async () => {
    await como(dueno).put('/plan/baja').send({ plan: 'BASICO' }).expect(200);
    await vencer();
    await app.get(BajaPlanService).aplicarVencidas();
    expect((await usuario(ids.empleado)).activo).toBe(false);

    const admin = await prisma.adminPlataforma.create({
      data: {
        email: email('panel'),
        nombre: 'Equipo StockAI',
        passwordHash: await hash(password, 4),
      },
    });
    await app
      .get(EmpresasPlataformaService)
      .cambiarPlan(negocioId, admin.id, 'COMPLETO');

    for (const nombre of ['admin', 'encargado', 'empleado']) {
      expect(await usuario(ids[nombre])).toMatchObject({
        activo: true,
        desactivadoPorPlan: false,
      });
    }
    const sucursal = await prisma.sucursal.findUniqueOrThrow({
      where: { id: norte },
    });
    expect(sucursal.soloConsulta).toBe(false);
  });

  it('solo la pide quien gestiona el plan', async () => {
    const token = (await login('admin').expect(200)).body.token;
    await como(token).get('/plan/baja?plan=BASICO').expect(403);
    await como(token).put('/plan/baja').send({ plan: 'BASICO' }).expect(403);
  });
});
