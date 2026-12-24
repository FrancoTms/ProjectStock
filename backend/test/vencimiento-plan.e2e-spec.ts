import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { hash } from 'bcrypt';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { EnvioAvisosService } from './../src/avisos/envio-avisos.service.js';
import { CorreoService, type Correo } from './../src/correo/correo.service.js';
import { cargarPlanes } from './../src/planes/cargar-planes.js';
import { VencimientoPlanService } from './../src/planes/vencimiento-plan.service.js';
import {
  diasParaVencer,
  fechaLocal,
  finDelDia,
  sumarDias,
  sumarUnMes,
  vencimientoDe,
} from './../src/planes/vencimiento.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { borrarEmpresas } from './borrar-empresas.js';
import { borrarUsuarios } from './borrar-usuarios.js';
import { verificarCorreo } from './verificar-correo.js';

const ZONA = 'America/Argentina/Buenos_Aires';

describe('Fechas del vencimiento', () => {
  it('el plan rige hasta el final del día, en la zona de la empresa', () => {
    expect(finDelDia('2027-01-31', ZONA).toISOString()).toBe(
      '2027-02-01T02:59:59.999Z',
    );
    expect(finDelDia('2027-01-31', 'Europe/Madrid').toISOString()).toBe(
      '2027-01-31T22:59:59.999Z',
    );
    // Vuelve a dar el mismo día, también al cambiar la hora.
    for (const fecha of ['2027-04-03', '2027-09-04', '2027-12-31']) {
      const zona = 'America/Santiago';
      expect(fechaLocal(finDelDia(fecha, zona), zona)).toBe(fecha);
    }
  });

  it('suma un mes sin pasarse de los meses cortos', () => {
    expect(sumarUnMes('2027-01-15')).toBe('2027-02-15');
    expect(sumarUnMes('2027-01-31')).toBe('2027-02-28');
    expect(sumarUnMes('2028-01-31')).toBe('2028-02-29');
    expect(sumarUnMes('2026-12-24')).toBe('2027-01-24');
  });

  it('pasa de por vencer a la gracia de 5 días y al modo consulta', () => {
    const vence = finDelDia('2027-01-20', ZONA);
    const el = (fecha: string) => new Date(`${fecha}:00-03:00`);
    const situacion = (fecha: string) =>
      vencimientoDe(vence, ZONA, el(fecha)).situacion;
    expect(situacion('2027-01-12T23:59')).toBe('AL_DIA');
    expect(situacion('2027-01-13T00:00')).toBe('POR_VENCER');
    expect(situacion('2027-01-20T23:59')).toBe('POR_VENCER');
    expect(situacion('2027-01-21T00:00')).toBe('EN_GRACIA');
    expect(situacion('2027-01-25T23:59')).toBe('EN_GRACIA');
    expect(situacion('2027-01-26T00:00')).toBe('VENCIDO');
    expect(vencimientoDe(null, ZONA).situacion).toBe('AL_DIA');
    expect(diasParaVencer(vence, ZONA, el('2027-01-13T23:00'))).toBe(7);
    expect(diasParaVencer(vence, ZONA, el('2027-01-21T01:00'))).toBe(-1);
  });
});

describe('Vencimiento y renovación del plan (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let vencimientos: VencimientoPlanService;

  const DOMINIO = '@vencimiento-e2e.test';
  const SUFIJO = ' vencimiento-e2e';
  const password = 'Segura123';
  const enviar = vi.fn<(correo: Correo) => Promise<void>>();

  let panel: string;
  let dueno: string;
  let negocioId: string;

  const servidor = () => request(app.getHttpServer());
  const como = (token: string) => {
    const pedir =
      (metodo: 'get' | 'post' | 'put' | 'patch' | 'delete') => (url: string) =>
        servidor()
          [metodo](`/api${url}`)
          .set('Authorization', `Bearer ${token}`);
    return {
      get: pedir('get'),
      post: pedir('post'),
      put: pedir('put'),
      patch: pedir('patch'),
      delete: pedir('delete'),
    };
  };
  const hoy = () => fechaLocal(new Date(), ZONA);
  // El plan vence dentro de esa cantidad de días (negativo: ya venció).
  const venceEn = (dias: number) =>
    prisma.suscripcion.update({
      where: { negocioId },
      data: {
        venceEn: finDelDia(sumarDias(hoy(), dias), ZONA),
        avisoVencimiento: null,
      },
    });
  // Corre la tarea a esa hora local, tantos días después de hoy. Solo sobre esta
  // empresa: los otros archivos corren en paralelo.
  const avisar = (dias = 0, hora = 10) =>
    vencimientos.avisar(
      new Date(
        `${sumarDias(hoy(), dias)}T${String(hora).padStart(2, '0')}:00:00-03:00`,
      ),
      { negocioId },
    );
  const titulos = async (token = dueno) =>
    (
      (await como(token).get('/avisos').expect(200)).body.avisos as {
        titulo: string;
      }[]
    ).map((a) => a.titulo);
  const pagar = (hasta: string, detalle?: string) =>
    como(panel)
      .post(`/plataforma/empresas/${negocioId}/pagos`)
      .send({ hasta, detalle });
  const suscripcion = () =>
    prisma.suscripcion.findUniqueOrThrow({ where: { negocioId } });
  const crearEmpleado = async () => {
    const { id: rolId } = await prisma.rol.findFirstOrThrow({
      where: { negocioId, clave: 'EMPLEADO' },
    });
    const email = `empleado${DOMINIO}`;
    await prisma.usuario.create({
      data: {
        negocioId,
        rolId,
        nombre: 'Empleado',
        email,
        emailVerificado: true,
        passwordHash: await hash(password, 4),
      },
    });
    const res = await servidor()
      .post('/api/auth/login')
      .send({ email, password })
      .expect(200);
    return res.body.token as string;
  };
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
    vencimientos = app.get(VencimientoPlanService);
    await cargarPlanes(prisma);
  });

  beforeEach(async () => {
    await limpiar();
    enviar.mockReset().mockResolvedValue(undefined);
    await prisma.adminPlataforma.create({
      data: {
        email: `admin${DOMINIO}`,
        nombre: 'Equipo StockAI',
        passwordHash: await hash(password, 4),
      },
    });
    panel = (
      await servidor()
        .post('/api/plataforma/auth/login')
        .send({ email: `admin${DOMINIO}`, password })
        .expect(200)
    ).body.token;
    const email = `dueno${DOMINIO}`;
    await servidor()
      .post('/api/auth/registro')
      .send({ nombre: 'Dueño', email, password })
      .expect(201);
    await verificarCorreo(prisma, email);
    dueno = (
      await servidor()
        .post('/api/auth/login')
        .send({ email, password })
        .expect(200)
    ).body.token;
    negocioId = (
      await como(dueno)
        .post('/empresas')
        .send({ nombre: `Kiosco${SUFIJO}`, plan: 'BASICO' })
        .expect(201)
    ).body.id;
    await prisma.suscripcion.update({
      where: { negocioId },
      data: { plan: { connect: { codigo: 'COMPLETO' } } },
    });
    enviar.mockClear();
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  it('avisa una vez en cada etapa, dentro del sistema y por correo', async () => {
    const empleado = await crearEmpleado();
    await venceEn(8);
    await avisar();
    expect(await titulos()).toEqual([]);

    await avisar(1);
    await avisar(1, 20);
    await avisar(2);
    expect(await titulos()).toEqual(['Tu plan Completo vence en 7 días']);
    await avisar(7);
    await avisar(8);
    await avisar(9);
    await avisar(13);
    await avisar(14);
    await avisar(20);
    const esperados = [
      'Tu empresa quedó en modo consulta',
      'Venció tu plan Completo',
      'Tu plan Completo vence mañana',
      'Tu plan Completo vence en 7 días',
    ];
    expect(await titulos()).toEqual(esperados);
    expect(await titulos(empleado)).toEqual([]);

    await app
      .get(EnvioAvisosService)
      .enviarPendientes(new Date(Date.now() + 1000), { negocioId });
    expect(enviar.mock.calls.map(([c]) => c.asunto).sort()).toEqual(
      [...esperados].sort(),
    );
    expect(enviar.mock.calls[0][0]).toMatchObject({ para: `dueno${DOMINIO}` });
    expect(enviar.mock.calls[0][0].texto).toContain('/plan');
  });

  it('no avisa de madrugada, ni dos veces si corre en paralelo', async () => {
    await venceEn(7);
    await avisar(0, 8);
    expect(await titulos()).toEqual([]);
    await Promise.all([avisar(), avisar(), avisar()]);
    expect(await titulos()).toEqual(['Tu plan Completo vence en 7 días']);
  });

  it('si la tarea estuvo parada, avisa solo la etapa actual', async () => {
    await venceEn(4);
    await avisar();
    expect(await titulos()).toEqual(['Tu plan Completo vence en 4 días']);
    await venceEn(-1);
    await avisar();
    expect((await titulos())[0]).toBe('Venció tu plan Completo');
    expect(await titulos()).toHaveLength(2);
  });

  it('no avisa a empresas suspendidas ni a las que no tienen vencimiento', async () => {
    await avisar();
    await venceEn(1);
    await prisma.negocio.update({
      where: { id: negocioId },
      data: { estado: 'SUSPENDIDO' },
    });
    await avisar();
    expect(await prisma.aviso.count({ where: { negocioId } })).toBe(0);
  });

  it('en la gracia sigue el servicio completo y se informa el plazo', async () => {
    await venceEn(-5);
    await como(dueno).post('/sucursales').send({ nombre: 'Norte' }).expect(201);
    const plan = await como(dueno).get('/plan').expect(200);
    expect(plan.body).toMatchObject({
      estado: 'ACTIVA',
      vencimiento: {
        situacion: 'EN_GRACIA',
        dias: -5,
        graciaHasta: finDelDia(hoy(), ZONA).toISOString(),
      },
    });
    const { body } = await como(dueno).get('/empresas/actual').expect(200);
    expect(body.empresa.suscripcion.vencimiento.situacion).toBe('EN_GRACIA');
  });

  it('después de la gracia se consulta pero no se opera', async () => {
    const empleado = await crearEmpleado();
    await venceEn(-6);
    for (const url of ['/sucursales', '/usuarios', '/roles', '/avisos']) {
      await como(dueno).get(url).expect(200);
    }
    const res = await como(dueno)
      .post('/sucursales')
      .send({ nombre: 'Norte' })
      .expect(403);
    expect(res.body).toMatchObject({ codigo: 'PLAN_VENCIDO' });
    await como(dueno).patch('/empresas/actual').send({}).expect(403);
    await como(dueno).delete('/empresas/actual/logo').expect(403);
    await como(empleado).post('/sucursales').send({}).expect(403);
    expect((await como(dueno).get('/plan').expect(200)).body.estado).toBe(
      'VENCIDA',
    );

    // Lo que no registra operaciones sigue disponible.
    const principal = await prisma.sucursal.findFirstOrThrow({
      where: { negocioId },
    });
    await como(dueno).put('/avisos/leidos').expect(204);
    await como(dueno)
      .put('/sucursales/activa')
      .send({ sucursalId: principal.id })
      .expect(200);
    await como(dueno)
      .patch('/perfil/password')
      .send({ passwordActual: password, passwordNueva: 'Nueva1234' })
      .expect(204);
    await como(dueno)
      .put('/plan/baja')
      .send({ plan: 'BASICO', usuarios: [], sucursales: [] })
      .expect(200);
    await como(dueno)
      .put('/plan/solicitud')
      .send({ plan: 'COMPLETO' })
      .expect(200);
  });

  it('con el plan vencido no se puede aceptar una invitación', async () => {
    const sucursal = await prisma.sucursal.findFirstOrThrow({
      where: { negocioId },
    });
    const rol = await prisma.rol.findFirstOrThrow({
      where: { negocioId, clave: 'EMPLEADO' },
    });
    await como(dueno)
      .post('/invitaciones')
      .send({
        email: `invitada${DOMINIO}`,
        rolId: rol.id,
        sucursalIds: [sucursal.id],
      })
      .expect(201);
    const token = /\/invitacion#(\S+)/.exec(enviar.mock.lastCall![0].texto)![1];
    const consultar = () =>
      servidor().post('/api/invitaciones/consulta').send({ token });
    expect((await consultar()).status).toBeLessThan(300);
    await venceEn(-6);
    const res = await consultar().expect(403);
    expect(res.body.codigo).toBe('EMPRESA_NO_DISPONIBLE');
  });

  it('al registrar el pago vuelve el servicio de inmediato, sin perder datos', async () => {
    await venceEn(-20);
    await avisar();
    await como(dueno).post('/sucursales').send({ nombre: 'Norte' }).expect(403);

    // Sin servicio, el mes nuevo se cuenta desde hoy.
    const detalle = await como(panel)
      .get(`/plataforma/empresas/${negocioId}`)
      .expect(200);
    expect(detalle.body).toMatchObject({
      proximoVencimiento: sumarUnMes(hoy()),
      vencimiento: { situacion: 'VENCIDO' },
    });

    const hasta = sumarUnMes(hoy());
    const res = await pagar(hasta, ' Transferencia 123 ').expect(201);
    expect(res.body).toMatchObject({
      vencimiento: {
        situacion: 'AL_DIA',
        venceEn: finDelDia(hasta, ZONA).toISOString(),
      },
      proximoVencimiento: sumarUnMes(hasta),
    });
    expect(res.body.historial[0]).toMatchObject({
      tipo: 'PAGO',
      motivo: 'Transferencia 123',
      responsable: 'Equipo StockAI',
      venceEn: finDelDia(hasta, ZONA).toISOString(),
    });
    await como(dueno).post('/sucursales').send({ nombre: 'Norte' }).expect(201);
    expect((await titulos())[0]).toBe('Registramos tu pago');

    // El período nuevo vuelve a tener sus avisos.
    expect((await suscripcion()).avisoVencimiento).toBeNull();
  });

  it('en la gracia, el mes siguiente se cuenta desde el vencimiento', async () => {
    await venceEn(-3);
    const res = await como(panel)
      .get(`/plataforma/empresas/${negocioId}`)
      .expect(200);
    expect(res.body.proximoVencimiento).toBe(sumarUnMes(sumarDias(hoy(), -3)));
  });

  it('valida la fecha del pago y permite corregirla', async () => {
    await pagar(sumarDias(hoy(), -1)).expect(400);
    await pagar(sumarDias(hoy(), 1000)).expect(400);
    await pagar('2027-02-31').expect(400);
    await pagar('mañana').expect(400);
    expect((await suscripcion()).venceEn).toBeNull();

    await pagar(sumarDias(hoy(), 300)).expect(201);
    await pagar(sumarDias(hoy(), 300)).expect(409);
    await pagar(sumarDias(hoy(), 30)).expect(201);
    await como(dueno)
      .post(`/plataforma/empresas/${negocioId}/pagos`)
      .send({ hasta: sumarDias(hoy(), 60) })
      .expect(401);
  });

  it('renovar no posterga una baja programada; corregir para antes la adelanta', async () => {
    await pagar(sumarDias(hoy(), 30)).expect(201);
    const res = await como(dueno)
      .put('/plan/baja')
      .send({ plan: 'BASICO' })
      .expect(200);
    const primero = finDelDia(sumarDias(hoy(), 30), ZONA);
    expect(res.body.baja.aplicaEn).toBe(primero.toISOString());
    await pagar(sumarDias(hoy(), 60)).expect(201);
    expect((await suscripcion()).bajaAplicaEn).toEqual(primero);
    await pagar(sumarDias(hoy(), 10)).expect(201);
    expect((await suscripcion()).bajaAplicaEn).toEqual(
      finDelDia(sumarDias(hoy(), 10), ZONA),
    );
  });
});
