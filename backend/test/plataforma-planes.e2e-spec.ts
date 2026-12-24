import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { hash } from 'bcrypt';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { cargarPlanes } from './../src/planes/cargar-planes.js';
import { compararPlan, type PlanNuevo } from './../src/planes/cambios-plan.js';
import { fechaLocal, sumarDias } from './../src/planes/vencimiento.js';
import { Prisma } from './../src/generated/prisma/client.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { borrarEmpresas } from './borrar-empresas.js';
import { borrarUsuarios } from './borrar-usuarios.js';
import { verificarCorreo } from './verificar-correo.js';

const ZONA = 'America/Argentina/Buenos_Aires';

describe('Cambios de un plan', () => {
  const plan = {
    descripcion: 'Uno',
    usuariosDescripcion: '2 cuentas',
    maxUsuarios: 2,
    maxAdministradores: 1,
    maxSucursales: null,
    funciones: ['INVITACIONES', 'REPOSICION'],
    caracteristicas: [{ titulo: 'Caja', valor: '1' }],
  };
  const guardado = { ...plan, precioMensual: new Prisma.Decimal('15000.5') };
  const nuevo: PlanNuevo = { ...plan, precioMensual: 15000.5 };

  it('no registra nada si quedó igual, aunque cambie el orden', () => {
    expect(
      compararPlan(guardado, {
        ...nuevo,
        funciones: ['REPOSICION', 'INVITACIONES'],
      }),
    ).toEqual([]);
  });

  it('registra el valor anterior y el nuevo de cada cosa', () => {
    expect(
      compararPlan(guardado, {
        ...nuevo,
        precioMensual: null,
        maxUsuarios: null,
        funciones: ['REPOSICION', 'FIDELIZACION'],
        caracteristicas: [{ titulo: 'Caja', valor: '2' }],
      }),
    ).toEqual([
      { campo: 'precioMensual', antes: '15000.50', despues: null },
      { campo: 'maxUsuarios', antes: 2, despues: null },
      { campo: 'funcion', nombre: 'INVITACIONES', antes: true, despues: false },
      { campo: 'funcion', nombre: 'FIDELIZACION', antes: false, despues: true },
      { campo: 'caracteristica', nombre: 'Caja', antes: '1', despues: '2' },
    ]);
  });
});

describe('Configuración de planes desde el panel (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@plataforma-planes-e2e.test';
  const SUFIJO = ' plataforma-planes-e2e';
  const password = 'Segura123';
  // Un plan propio: los otros archivos usan los del catálogo en paralelo.
  const PLAN = 'PRUEBA_PANEL_E2E';
  const RUTA = `/plataforma/planes/${PLAN}`;

  let panel: string;
  let dueno: string;
  let negocioId: string;

  type Plan = Record<string, unknown> & { codigo: string };

  const servidor = () => request(app.getHttpServer());
  const como = (token: string) => {
    const pedir =
      (metodo: 'get' | 'post' | 'put' | 'delete') => (url: string) =>
        servidor()
          [metodo](`/api${url}`)
          .set('Authorization', `Bearer ${token}`);
    return {
      get: pedir('get'),
      post: pedir('post'),
      put: pedir('put'),
      delete: pedir('delete'),
    };
  };
  const verPlan = async () => {
    const res = await como(panel).get('/plataforma/planes').expect(200);
    return (res.body.planes as Plan[]).find((p) => p.codigo === PLAN);
  };
  // El plan como está, con esos cambios: lo que manda el formulario.
  const con = async (cambios: object) => {
    const plan = (await verPlan())!;
    const precio = plan.precioMensual;
    return {
      precioMensual: precio === null ? null : Number(precio),
      maxUsuarios: plan.maxUsuarios,
      maxAdministradores: plan.maxAdministradores,
      maxSucursales: plan.maxSucursales,
      funciones: plan.funciones,
      descripcion: plan.descripcion,
      usuariosDescripcion: plan.usuariosDescripcion,
      caracteristicas: plan.caracteristicas,
      actualizadoEn: plan.actualizadoEn,
      ...cambios,
    };
  };
  const editar = async (cambios: object) =>
    como(panel)
      .put(RUTA)
      .send(await con(cambios));
  const vistaPrevia = async (cambios: object) =>
    como(panel)
      .post(`${RUTA}/vista-previa`)
      .send(await con(cambios));
  const historial = async () => {
    const res = await como(panel)
      .get('/plataforma/planes/historial')
      .expect(200);
    return (res.body as { plan: { codigo: string } }[]).filter(
      (evento) => evento.plan.codigo === PLAN,
    );
  };
  const pagarHasta = (dias: number) =>
    como(panel)
      .post(`/plataforma/empresas/${negocioId}/pagos`)
      .send({ hasta: sumarDias(fechaLocal(new Date(), ZONA), dias) })
      .expect(201);
  const usarPlan = () =>
    prisma.suscripcion.update({
      where: { negocioId },
      data: { plan: { connect: { codigo: PLAN } }, precioMensual: '10000' },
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
  const limpiar = async () => {
    await borrarUsuarios(prisma, { email: { endsWith: DOMINIO } });
    await borrarEmpresas(prisma, { nombre: { endsWith: SUFIJO } });
    await prisma.eventoPlan.deleteMany({ where: { plan: { codigo: PLAN } } });
    await prisma.plan.deleteMany({ where: { codigo: PLAN } });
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
        passwordHash: await hash(password, 4),
      },
    });
    const res = await servidor()
      .post('/api/plataforma/auth/login')
      .send({ email: `admin${DOMINIO}`, password })
      .expect(200);
    panel = res.body.token;
    await prisma.plan.create({
      data: {
        codigo: PLAN,
        nombre: 'Prueba',
        usuariosDescripcion: '3 cuentas',
        precioMensual: '10000',
        maxUsuarios: 3,
        maxAdministradores: 1,
        maxSucursales: 3,
        caracteristicas: [{ titulo: 'Sucursales', valor: '3' }],
        funciones: ['FACTURACION_ELECTRONICA'],
        orden: 99,
        activo: false,
      },
    });
    dueno = await registrar('dueno');
    const empresa = await como(dueno)
      .post('/empresas')
      .send({ nombre: `Ferretería${SUFIJO}`, plan: 'BASICO' })
      .expect(201);
    negocioId = empresa.body.id;
    await usarPlan();
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  it('lista los planes con sus límites, funciones y cantidad de empresas', async () => {
    expect(await verPlan()).toMatchObject({
      nombre: 'Prueba',
      precioMensual: '10000',
      maxUsuarios: 3,
      funciones: ['FACTURACION_ELECTRONICA'],
      activo: false,
      empresas: 1,
      sePuedeEliminar: false,
    });
    const res = await como(panel).get('/plataforma/planes').expect(200);
    expect(res.body.funciones).toContainEqual({
      codigo: 'INVITACIONES',
      nombre: 'las invitaciones por correo',
    });
    // Una dada de baja no cuenta como afectada, pero impide eliminarlo.
    await prisma.negocio.update({
      where: { id: negocioId },
      data: { estado: 'BAJA' },
    });
    expect(await verPlan()).toMatchObject({
      empresas: 0,
      sePuedeEliminar: false,
    });
  });

  it('el precio nuevo rige para las actuales recién al renovar', async () => {
    await pagarHasta(10);
    expect((await editar({ precioMensual: 12500.5 })).status).toBe(200);

    let plan = (await como(dueno).get('/plan').expect(200)).body;
    expect(plan.precioMensual).toBe('10000');
    expect(plan.plan.precioMensual).toBe('12500.5');

    // Corregir la fecha para antes no es una renovación.
    await pagarHasta(5);
    plan = (await como(dueno).get('/plan').expect(200)).body;
    expect(plan.precioMensual).toBe('10000');

    const res = await pagarHasta(40);
    expect(res.body).toMatchObject({
      precioMensual: '12500.5',
      plan: { codigo: PLAN, precioMensual: '12500.5' },
    });
    plan = (await como(dueno).get('/plan').expect(200)).body;
    expect(plan.precioMensual).toBe('12500.5');
  });

  it('al empezar un plan se paga el precio de ese momento', async () => {
    await prisma.suscripcion.update({
      where: { negocioId },
      data: { plan: { connect: { codigo: 'BASICO' } }, precioMensual: null },
    });
    await editar({ precioMensual: 20000 });
    await prisma.plan.update({
      where: { codigo: PLAN },
      data: { activo: true },
    });
    const res = await como(panel)
      .put(`/plataforma/empresas/${negocioId}/plan`)
      .send({ plan: PLAN })
      .expect(200);
    expect(res.body.precioMensual).toBe('20000');
  });

  it('muestra a cuántas empresas alcanza antes de guardar', async () => {
    await como(dueno).post('/sucursales').send({ nombre: 'Norte' }).expect(201);
    const cambios = {
      maxSucursales: 1,
      maxUsuarios: 1,
      funciones: ['INVITACIONES'],
    };
    const res = await vistaPrevia(cambios);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      cambios: [
        { campo: 'maxUsuarios', antes: 3, despues: 1 },
        { campo: 'maxSucursales', antes: 3, despues: 1 },
        {
          campo: 'funcion',
          nombre: 'FACTURACION_ELECTRONICA',
          antes: true,
          despues: false,
        },
        {
          campo: 'funcion',
          nombre: 'INVITACIONES',
          antes: false,
          despues: true,
        },
      ],
      empresas: 1,
      // El único usuario entra en el límite nuevo; las dos sucursales no.
      superan: { usuarios: 0, administradores: 0, sucursales: 1 },
    });
    // La vista previa no guarda nada.
    expect(await verPlan()).toMatchObject({ maxSucursales: 3 });
    expect(await historial()).toEqual([]);

    // Al confirmar rige en el momento, sin desactivar lo que ya tenía.
    expect((await editar(cambios)).status).toBe(200);
    const rechazo = await como(dueno)
      .post('/sucursales')
      .send({ nombre: 'Sur' })
      .expect(403);
    expect(rechazo.body).toMatchObject({
      codigo: 'LIMITE_ALCANZADO',
      limite: 1,
      usados: 2,
    });
    const permisos = await como(dueno).get('/permisos/mios').expect(200);
    expect(permisos.body.plan.funciones).toEqual(['INVITACIONES']);
  });

  it('al subir el límite vuelven las sucursales solo para consulta', async () => {
    const norte = await como(dueno)
      .post('/sucursales')
      .send({ nombre: 'Norte' })
      .expect(201);
    await prisma.sucursal.update({
      where: { id: norte.body.id },
      data: { soloConsulta: true },
    });
    const enConsulta = async () =>
      (
        await prisma.sucursal.findUniqueOrThrow({
          where: { id: norte.body.id },
        })
      ).soloConsulta;
    await editar({ precioMensual: 11000 });
    expect(await enConsulta()).toBe(true);
    await editar({ maxSucursales: null });
    expect(await enConsulta()).toBe(false);
  });

  it('cada cambio queda registrado con fecha y responsable', async () => {
    await editar({ precioMensual: 12000, descripcion: 'Nueva' });
    await como(panel).put(`${RUTA}/oferta`).send({ activo: true }).expect(200);
    await como(panel).put(`${RUTA}/oferta`).send({ activo: false }).expect(200);
    expect(await historial()).toMatchObject([
      { tipo: 'FIN_OFERTA', cambios: [], responsable: 'Equipo StockAI' },
      { tipo: 'VUELTA_OFERTA' },
      {
        tipo: 'EDICION',
        responsable: 'Equipo StockAI',
        creadoEn: expect.any(String),
        empresas: 1,
        cambios: [
          { campo: 'precioMensual', antes: '10000.00', despues: '12000.00' },
          { campo: 'descripcion', antes: null, despues: 'Nueva' },
        ],
      },
    ]);
  });

  it('dejar de ofrecerlo no toca a quien lo tiene ni a quien ya lo pidió', async () => {
    const enCatalogo = async () =>
      ((await servidor().get('/api/planes').expect(200)).body as Plan[]).some(
        (p) => p.codigo === PLAN,
      );
    await como(panel).put(`${RUTA}/oferta`).send({ activo: true }).expect(200);
    expect(await enCatalogo()).toBe(true);
    await como(panel).put(`${RUTA}/oferta`).send({ activo: true }).expect(409);

    // Otra empresa lo pide antes de que se deje de ofrecer.
    const otra = await registrar('otra');
    const kiosco = await como(otra)
      .post('/empresas')
      .send({ nombre: `Kiosco${SUFIJO}`, plan: PLAN })
      .expect(201);
    await como(panel).put(`${RUTA}/oferta`).send({ activo: false }).expect(200);
    expect(await enCatalogo()).toBe(false);

    const { body } = await como(dueno).get('/plan').expect(200);
    expect(body.plan.codigo).toBe(PLAN);
    await como(otra).put('/plan/solicitud').send({ plan: PLAN }).expect(400);
    await como(panel)
      .put(`/plataforma/empresas/${kiosco.body.id}/plan`)
      .send({ plan: PLAN })
      .expect(200);

    // Sin haberlo pedido, no se le puede asignar.
    const tercera = await como(await registrar('tercera'))
      .post('/empresas')
      .send({ nombre: `Bazar${SUFIJO}`, plan: 'BASICO' })
      .expect(201);
    await como(panel)
      .put(`/plataforma/empresas/${tercera.body.id}/plan`)
      .send({ plan: PLAN })
      .expect(404);
  });

  it('solo se elimina un plan sin empresas, y el seed no lo vuelve a crear', async () => {
    const res = await como(panel).delete(RUTA).expect(409);
    expect(res.body.message).toBe(
      'El plan Prueba no se puede eliminar: hay 1 empresa que lo tiene o lo pidió. Podés dejar de ofrecerlo.',
    );
    // Tampoco si solo lo pidió.
    await prisma.suscripcion.update({
      where: { negocioId },
      data: {
        plan: { connect: { codigo: 'BASICO' } },
        planSolicitado: { connect: { codigo: PLAN } },
      },
    });
    await como(panel).delete(RUTA).expect(409);

    await como(dueno).delete('/plan/solicitud').expect(200);
    await como(panel).delete(RUTA).expect(200);
    expect(await verPlan()).toBeUndefined();
    await como(panel).delete(RUTA).expect(404);
    await como(panel).put(`${RUTA}/oferta`).send({ activo: true }).expect(404);
    expect(await historial()).toMatchObject([
      { tipo: 'ELIMINACION', responsable: 'Equipo StockAI' },
    ]);
    const { eliminadoEn } = await prisma.plan.findUniqueOrThrow({
      where: { codigo: PLAN },
    });
    expect(eliminadoEn).not.toBeNull();

    // Con el que empiezan las empresas nuevas no se elimina nunca.
    await como(panel).delete('/plataforma/planes/BASICO').expect(409);
  });

  it('no pisa lo que cambió otra persona mientras tanto', async () => {
    const viejo = await con({ precioMensual: 1 });
    await editar({ precioMensual: 2 });
    await como(panel).put(RUTA).send(viejo).expect(409);
    await como(panel).post(`${RUTA}/vista-previa`).send(viejo).expect(409);
    expect(await verPlan()).toMatchObject({ precioMensual: '2' });
  });

  it('rechaza datos inválidos', async () => {
    for (const cambios of [
      {},
      { precioMensual: -1 },
      { precioMensual: 10.555 },
      { precioMensual: '10000' },
      { precioMensual: undefined },
      { maxUsuarios: 0 },
      { maxSucursales: 1.5 },
      { maxUsuarios: 2, maxAdministradores: 3 },
      { funciones: ['NO_EXISTE'] },
      { funciones: ['INVITACIONES', 'INVITACIONES'] },
      { usuariosDescripcion: ' ' },
      { caracteristicas: [] },
      { caracteristicas: [{ titulo: 'Otra', valor: '3' }] },
      { caracteristicas: [{ titulo: 'Sucursales', valor: ' ' }] },
      { codigo: 'OTRO' },
    ]) {
      expect([cambios, (await editar(cambios)).status]).toEqual([cambios, 400]);
    }
    expect(await historial()).toEqual([]);
  });

  it('solo lo usa el equipo de StockAI', async () => {
    const datos = await con({ precioMensual: 1 });
    await servidor().get('/api/plataforma/planes').expect(401);
    await como(dueno).get('/plataforma/planes').expect(401);
    await como(dueno).get('/plataforma/planes/historial').expect(401);
    await como(dueno).put(RUTA).send(datos).expect(401);
    await como(dueno).delete(RUTA).expect(401);
  });
});
