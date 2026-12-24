import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { type Correo, CorreoService } from './../src/correo/correo.service.js';
import { cargarPlanes } from './../src/planes/cargar-planes.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { borrarEmpresas } from './borrar-empresas.js';
import { borrarUsuarios } from './borrar-usuarios.js';
import { verificarCorreo } from './verificar-correo.js';

describe('Aceptación de invitación (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@aceptacion-e2e.test';
  const SUFIJO = ' aceptacion-e2e';
  const password = 'Segura123';
  const invitado = `invitada${DOMINIO}`;
  const enviar = vi.fn<(correo: Correo) => Promise<void>>();

  let dueno: string;
  let negocioId: string;
  let roles: Record<string, string>;
  let centro: string;
  let norte: string;

  const post = (url: string, datos: object = {}, token?: string) => {
    const pedido = request(app.getHttpServer()).post(`/api/${url}`);
    if (token) void pedido.set('Authorization', `Bearer ${token}`);
    return pedido.send(datos);
  };
  const get = (url: string, token: string) =>
    request(app.getHttpServer())
      .get(`/api/${url}`)
      .set('Authorization', `Bearer ${token}`);
  const registrar = async (email: string) => {
    await post('auth/registro', { nombre: 'Ana', email, password }).expect(201);
    await verificarCorreo(prisma, email);
    const res = await post('auth/login', { email, password }).expect(200);
    return res.body.token as string;
  };
  const crearEmpresa = async (token: string, nombre: string) =>
    (
      await post(
        'empresas',
        { nombre: `${nombre}${SUFIJO}`, plan: 'BASICO' },
        token,
      ).expect(201)
    ).body.id as string;
  const ponerPlan = (codigo: string) =>
    prisma.suscripcion.update({
      where: { negocioId },
      data: { plan: { connect: { codigo } } },
    });
  const ultimoToken = () =>
    /\/invitacion#(\S+)/.exec(enviar.mock.lastCall![0].texto)![1];
  const invitar = async (datos: object = {}) => {
    const { body } = await post(
      'invitaciones',
      {
        email: invitado,
        rolId: roles.EMPLEADO,
        sucursalIds: [centro, norte],
        ...datos,
      },
      dueno,
    ).expect(201);
    return { id: body.id as string, token: ultimoToken() };
  };
  const consultar = (token: string) => post('invitaciones/consulta', { token });
  const crearCuenta = (token: string, datos: object = {}) =>
    post('invitaciones/aceptacion/cuenta-nueva', {
      token,
      nombre: 'Invitada',
      password,
      ...datos,
    });
  const aceptar = (token: string, sesion?: string) =>
    post('invitaciones/aceptacion', { token }, sesion);
  const cuenta = (email = invitado) =>
    prisma.usuario.findUnique({
      where: { email },
      include: { sucursales: true },
    });
  const estadoDe = async (id: string) =>
    (await prisma.invitacion.findUniqueOrThrow({ where: { id } })).estado;
  const limpiar = async () => {
    await prisma.invitacion.deleteMany({
      where: { negocio: { nombre: { endsWith: SUFIJO } } },
    });
    await borrarUsuarios(prisma, { email: { endsWith: DOMINIO } });
    await borrarEmpresas(prisma, { nombre: { endsWith: SUFIJO } });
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
    dueno = await registrar(`dueno${DOMINIO}`);
    negocioId = await crearEmpresa(dueno, 'Cadena');
    await ponerPlan('COMPLETO');
    const lista = await prisma.rol.findMany({ where: { negocioId } });
    roles = Object.fromEntries(lista.map((r) => [r.clave, r.id]));
    centro = (await prisma.sucursal.findFirstOrThrow({ where: { negocioId } }))
      .id;
    norte = (await post('sucursales', { nombre: 'Norte' }, dueno).expect(201))
      .body.id;
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  it('muestra a qué se suma sin aceptar todavía', async () => {
    const { id, token } = await invitar();
    const res = await consultar(token).expect(200);
    expect(res.body).toEqual({
      email: invitado,
      expiraEn: expect.any(String),
      empresa: `Cadena${SUFIJO}`,
      rol: { nombre: 'Empleado', esAdministrador: false },
      sucursales: [
        { id: centro, nombre: 'Casa central' },
        { id: norte, nombre: 'Norte' },
      ],
      tieneCuenta: false,
    });
    expect(await estadoDe(id)).toBe('PENDIENTE');
  });

  it('sin cuenta: la crea con el rol y las sucursales, y entra', async () => {
    const { id, token } = await invitar();
    const { body } = await crearCuenta(token, { nombre: ' Eva ' }).expect(201);

    const yo = await get('auth/me', body.token).expect(200);
    expect(yo.body).toMatchObject({
      nombre: 'Eva',
      email: invitado,
      negocioId,
      passwordInicial: false,
      emailVerificado: true,
    });
    const mios = await get('permisos/mios', body.token).expect(200);
    expect(mios.body.rol.clave).toBe('EMPLEADO');
    const usuario = await cuenta();
    expect(usuario!.sucursales.map((s) => s.sucursalId).sort()).toEqual(
      [centro, norte].sort(),
    );
    const invitacion = await prisma.invitacion.findUniqueOrThrow({
      where: { id },
    });
    expect(invitacion.estado).toBe('ACEPTADA');
    expect(invitacion.aceptadaEn).not.toBeNull();
    const { body: avisos } = await get('avisos', dueno).expect(200);
    expect(avisos.avisos).toMatchObject([
      {
        mensaje: 'Eva se sumó a la empresa con el rol Empleado.',
        ruta: '/usuarios',
      },
    ]);
    await post('auth/login', { email: invitado, password }).expect(200);
  });

  it('valida los datos y no deja cambiar el correo', async () => {
    const { id, token } = await invitar();
    await crearCuenta(token, { nombre: ' ' }).expect(400);
    await crearCuenta(token, { password: 'corta' }).expect(400);
    await crearCuenta(token, { email: `otra${DOMINIO}` }).expect(400);
    expect(await cuenta()).toBeNull();
    expect(await estadoDe(id)).toBe('PENDIENTE');
  });

  it('con cuenta sin empresa: la asocia sin crear otra', async () => {
    const sesion = await registrar(invitado);
    // El enlace de la invitación también prueba que el correo es suyo (HU-01-14).
    await prisma.usuario.update({
      where: { email: invitado },
      data: { emailVerificado: false },
    });
    const previa = await cuenta();
    const { id, token } = await invitar({ rolId: roles.ENCARGADO });
    expect((await consultar(token).expect(200)).body.tieneCuenta).toBe(true);

    // Sin iniciar sesión no se puede, ni creando otra cuenta.
    await aceptar(token).expect(401);
    const duplicada = await crearCuenta(token).expect(409);
    expect(duplicada.body.codigo).toBe('CUENTA_EXISTENTE');
    expect(await estadoDe(id)).toBe('PENDIENTE');

    await aceptar(token, sesion).expect(204);
    const usuario = await cuenta();
    expect(usuario).toMatchObject({
      id: previa!.id,
      negocioId,
      rolId: roles.ENCARGADO,
      emailVerificado: true,
      passwordHash: previa!.passwordHash,
    });
    expect(usuario!.sucursales).toHaveLength(2);
    const desvio = Date.now() - usuario!.actualizadoEn.getTime();
    expect(Math.abs(desvio)).toBeLessThan(60_000);
    expect(await estadoDe(id)).toBe('ACEPTADA');
    // La misma sesión ya opera en la empresa.
    await get('sucursales/activa', sesion).expect(200);
  });

  it('no la acepta otra cuenta', async () => {
    const { id, token } = await invitar();
    const otra = await registrar(`otra${DOMINIO}`);
    const res = await aceptar(token, otra).expect(403);
    expect(res.body.codigo).toBe('OTRA_CUENTA');
    expect((await cuenta(`otra${DOMINIO}`))!.negocioId).toBeNull();
    expect(await estadoDe(id)).toBe('PENDIENTE');
  });

  it('no mueve una cuenta que mientras tanto creó su empresa', async () => {
    const { id, token } = await invitar();
    const sesion = await registrar(invitado);
    const propia = await crearEmpresa(sesion, 'Propia');
    for (const res of [
      await consultar(token).expect(409),
      await aceptar(token, sesion).expect(409),
    ]) {
      expect(res.body.codigo).toBe('CORREO_NO_DISPONIBLE');
    }
    expect((await cuenta())!.negocioId).toBe(propia);
    expect(await estadoDe(id)).toBe('PENDIENTE');
  });

  it('explica por qué el enlace ya no sirve', async () => {
    const { id, token } = await invitar();
    const casos = [
      [{ expiraEn: new Date(Date.now() - 1000) }, 'INVITACION_VENCIDA'],
      [{ estado: 'EXPIRADA' }, 'INVITACION_VENCIDA'],
      [{ estado: 'REVOCADA' }, 'INVITACION_REVOCADA'],
      [{ estado: 'ACEPTADA' }, 'INVITACION_USADA'],
    ] as const;
    for (const [data, codigo] of casos) {
      await prisma.invitacion.update({ where: { id }, data });
      for (const res of [
        await consultar(token).expect(410),
        await crearCuenta(token).expect(410),
      ]) {
        expect(res.body.codigo).toBe(codigo);
        expect(res.body.message).toContain('invitación nueva');
      }
    }
    const invalida = await consultar('no-existe').expect(410);
    expect(invalida.body.codigo).toBe('INVITACION_INVALIDA');
    await consultar('').expect(400);
    expect(await cuenta()).toBeNull();
  });

  it('al reenviarla, el enlace anterior deja de funcionar', async () => {
    const { id, token } = await invitar();
    await post(`invitaciones/${id}/reenvio`, {}, dueno).expect(200);
    await crearCuenta(token).expect(410);
    await crearCuenta(ultimoToken()).expect(201);
  });

  it('es de un solo uso, también con dos pedidos a la vez', async () => {
    const { token } = await invitar();
    const respuestas = await Promise.all([
      crearCuenta(token),
      crearCuenta(token),
    ]);
    const estados = respuestas.map((r) => r.status).sort();
    expect(estados).toEqual([201, 410]);
    await crearCuenta(token).expect(410);
    expect(
      await prisma.usuario.count({ where: { negocioId, email: invitado } }),
    ).toBe(1);
  });

  it('sin el plan Completo no da acceso y manda al administrador', async () => {
    const empleado = await invitar();
    const administrador = await invitar({
      email: `admin${DOMINIO}`,
      rolId: roles.ADMINISTRADOR,
    });
    for (const plan of ['BASICO', 'INTERMEDIO']) {
      await ponerPlan(plan);
      for (const { id, token } of [empleado, administrador]) {
        for (const res of [
          await consultar(token).expect(403),
          await crearCuenta(token).expect(403),
        ]) {
          expect(res.body.codigo).toBe('PLAN_SIN_INVITACIONES');
          expect(res.body.message).toContain('Contactá al administrador');
        }
        expect(await estadoDe(id)).toBe('PENDIENTE');
      }
    }
    expect(await cuenta()).toBeNull();
    // Si vuelve al plan Completo, el mismo enlace sirve.
    await ponerPlan('COMPLETO');
    await crearCuenta(empleado.token).expect(201);
  });

  it('la invitación a un dueño vale en cualquier plan', async () => {
    const { id, token } = await invitar();
    await prisma.invitacion.update({
      where: { id },
      data: { rolId: roles.DUENO },
    });
    // Empresa sin usuarios, como en el alta asistida (HU-01-37).
    await borrarUsuarios(prisma, { negocioId });
    await ponerPlan('BASICO');
    await crearCuenta(token).expect(201);
    expect((await cuenta())!.rolId).toBe(roles.DUENO);
  });

  it('respeta el límite de usuarios del plan', async () => {
    const { id, token } = await invitar();
    await prisma.invitacion.update({
      where: { id },
      data: { rolId: roles.DUENO },
    });
    // En Básico el único lugar ya lo ocupa el dueño actual.
    await ponerPlan('BASICO');
    const res = await crearCuenta(token).expect(403);
    expect(res.body.codigo).toBe('SIN_LUGAR');
    expect(await cuenta()).toBeNull();
    expect(await estadoDe(id)).toBe('PENDIENTE');
  });

  it('no suma a nadie a una empresa suspendida', async () => {
    const { token } = await invitar();
    await prisma.negocio.update({
      where: { id: negocioId },
      data: { estado: 'SUSPENDIDO' },
    });
    for (const res of [
      await consultar(token).expect(403),
      await crearCuenta(token).expect(403),
    ]) {
      expect(res.body.codigo).toBe('EMPRESA_NO_DISPONIBLE');
    }
    expect(await cuenta()).toBeNull();
  });
});
