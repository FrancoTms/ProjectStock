import { createHash } from 'node:crypto';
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

describe('Invitación de usuarios por correo (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@invitaciones-e2e.test';
  const SUFIJO = ' invitaciones-e2e';
  const password = 'Segura123';
  const invitado = `invitada${DOMINIO}`;
  const HORA = 3_600_000;
  const enviar = vi.fn<(correo: Correo) => Promise<void>>();

  let dueno: string;
  let negocioId: string;
  let roles: Record<string, string>;
  let centro: string;
  let norte: string;

  const post = (token: string, url: string, datos: object = {}) =>
    request(app.getHttpServer())
      .post(`/api/${url}`)
      .set('Authorization', `Bearer ${token}`)
      .send(datos);
  const listar = (token = dueno) =>
    request(app.getHttpServer())
      .get('/api/invitaciones')
      .set('Authorization', `Bearer ${token}`);
  const consultar = (token: string) =>
    request(app.getHttpServer())
      .post('/api/invitaciones/consulta')
      .send({ token });
  const vencer = (id: string) =>
    prisma.invitacion.update({
      where: { id },
      data: { expiraEn: new Date(Date.now() - 1000) },
    });
  const registrar = async (nombre: string) => {
    const email = `${nombre}${DOMINIO}`;
    await request(app.getHttpServer())
      .post('/api/auth/registro')
      .send({ nombre, email, password })
      .expect(201);
    await verificarCorreo(prisma, email);
    enviar.mockClear(); // el de verificación del registro
    return ingresar(email);
  };
  const ingresar = async (email: string) =>
    (
      await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email, password })
        .expect(200)
    ).body.token as string;
  const crearEmpresa = async (token: string, nombre: string) =>
    (
      await post(token, 'empresas', {
        nombre: `${nombre}${SUFIJO}`,
        plan: 'BASICO',
      }).expect(201)
    ).body.id as string;
  const ponerPlan = (codigo: string) =>
    prisma.suscripcion.update({
      where: { negocioId },
      data: { plan: { connect: { codigo } } },
    });
  const crearUsuario = async (nombre: string, clave: string) => {
    const email = `${nombre}${DOMINIO}`;
    await post(dueno, 'usuarios', {
      nombre,
      email,
      password,
      rolId: roles[clave],
    }).expect(201);
    await prisma.usuario.update({
      where: { email },
      data: { passwordInicial: false },
    });
    return ingresar(email);
  };
  const invitar = (datos: object = {}, token = dueno) =>
    post(token, 'invitaciones', {
      email: invitado,
      rolId: roles.EMPLEADO,
      sucursalIds: [centro],
      ...datos,
    });
  const tokenDelCorreo = (indice: number) =>
    /\/invitacion#(\S+)/.exec(enviar.mock.calls[indice][0].texto)![1];
  const hashDe = (token: string) =>
    createHash('sha256').update(token).digest('hex');
  const invitaciones = () =>
    prisma.invitacion.findMany({
      where: { negocioId },
      orderBy: { creadoEn: 'asc' },
      include: { sucursales: true },
    });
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
    dueno = await registrar('dueno');
    negocioId = await crearEmpresa(dueno, 'Cadena');
    await ponerPlan('COMPLETO');
    const lista = await prisma.rol.findMany({ where: { negocioId } });
    roles = Object.fromEntries(lista.map((r) => [r.clave, r.id]));
    centro = (await prisma.sucursal.findFirstOrThrow({ where: { negocioId } }))
      .id;
    norte = (await post(dueno, 'sucursales', { nombre: 'Norte' }).expect(201))
      .body.id;
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  it('crea la invitación pendiente y manda un enlace que vence a las 72 horas', async () => {
    const res = await invitar({
      email: `  Invitada${DOMINIO.toUpperCase()} `,
      sucursalIds: [centro, norte, norte],
    }).expect(201);
    expect(res.body).toMatchObject({
      email: invitado,
      estado: 'PENDIENTE',
      rol: { nombre: 'Empleado' },
      sucursales: [{ nombre: 'Casa central' }, { nombre: 'Norte' }],
    });

    expect(enviar).toHaveBeenCalledTimes(1);
    const { para, asunto, texto } = enviar.mock.calls[0][0];
    expect(para).toBe(invitado);
    expect(asunto).toContain(`Cadena${SUFIJO}`);
    expect(texto).toContain('Rol: Empleado');
    expect(texto).toContain('Sucursales: Casa central, Norte');

    const [fila] = await invitaciones();
    const token = tokenDelCorreo(0);
    expect(fila.tokenHash).toBe(hashDe(token));
    expect(JSON.stringify(res.body)).not.toContain(token);
    expect(JSON.stringify(res.body)).not.toContain(fila.tokenHash);
    expect(fila.sucursales.map((s) => s.sucursalId).sort()).toEqual(
      [centro, norte].sort(),
    );
    const horas = (fila.expiraEn.getTime() - Date.now()) / HORA;
    expect(horas).toBeGreaterThan(71.9);
    expect(horas).toBeLessThanOrEqual(72);
  });

  it('valida correo, rol y sucursales', async () => {
    await invitar({ email: 'no-es-un-correo' }).expect(400);
    await invitar({ rolId: 'no-es-un-id' }).expect(400);
    await invitar({ rolId: roles.DUENO }).expect(400);
    let res = await invitar({ sucursalIds: [] }).expect(400);
    expect(res.body.message).toBe('Elegí al menos una sucursal');
    await invitar({ sucursalIds: undefined }).expect(400);

    await prisma.sucursal.update({
      where: { id: norte },
      data: { activa: false },
    });
    res = await invitar({ sucursalIds: [norte] }).expect(400);
    expect(res.body.message).toBe(
      'Alguna de las sucursales elegidas no existe o está inactiva',
    );
    expect(await invitaciones()).toEqual([]);
    expect(enviar).not.toHaveBeenCalled();
  });

  it('a un administrador no hace falta elegirle sucursales', async () => {
    await invitar({
      rolId: roles.ADMINISTRADOR,
      sucursalIds: undefined,
    }).expect(201);
    const [fila] = await invitaciones();
    expect(fila.sucursales.map((s) => s.sucursalId)).toEqual([centro]);
    expect(enviar.mock.calls[0][0].texto).toContain('Sucursales: todas');
  });

  it('no invita a quien ya tiene empresa, sea esta u otra', async () => {
    await crearUsuario('empleado', 'EMPLEADO');
    await crearEmpresa(await registrar('ajeno'), 'Otra');

    const respuestas = [];
    for (const nombre of ['empleado', 'ajeno']) {
      const res = await invitar({ email: `${nombre}${DOMINIO}` }).expect(409);
      expect(res.body.codigo).toBe('CORREO_NO_DISPONIBLE');
      respuestas.push(res.body);
    }
    // No revela si el correo es de esta empresa o de otra.
    expect(respuestas[0]).toEqual(respuestas[1]);
    expect(await invitaciones()).toEqual([]);
    expect(enviar).not.toHaveBeenCalled();
  });

  it('invita a quien se registró pero todavía no tiene empresa', async () => {
    await registrar('invitada');
    await invitar().expect(201);
  });

  it('si ya hay una pendiente ofrece reenviarla en vez de crear otra', async () => {
    const { body: primera } = await invitar().expect(201);
    const res = await invitar({ rolId: roles.ENCARGADO }).expect(409);
    expect(res.body.codigo).toBe('INVITACION_PENDIENTE');
    expect(res.body.invitacion).toMatchObject({
      id: primera.id,
      rol: { nombre: 'Empleado' },
    });
    expect(enviar).toHaveBeenCalledTimes(1);

    await prisma.invitacion.update({
      where: { id: primera.id },
      data: { expiraEn: new Date(Date.now() + HORA) },
    });
    await post(dueno, `invitaciones/${primera.id}/reenvio`).expect(200);
    const filas = await invitaciones();
    expect(filas).toHaveLength(1);
    // El enlace anterior ya no sirve y el nuevo vuelve a durar 72 horas.
    expect(tokenDelCorreo(1)).not.toBe(tokenDelCorreo(0));
    expect(filas[0].tokenHash).toBe(hashDe(tokenDelCorreo(1)));
    expect(filas[0].expiraEn.getTime()).toBeGreaterThan(Date.now() + 71 * HORA);
  });

  it('dos pedidos a la vez crean una sola invitación', async () => {
    const respuestas = await Promise.all([invitar(), invitar(), invitar()]);
    expect(respuestas.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    expect(await invitaciones()).toHaveLength(1);
    expect(enviar).toHaveBeenCalledTimes(1);
  });

  it('una vencida no impide invitar de nuevo', async () => {
    const { body } = await invitar().expect(201);
    await prisma.invitacion.update({
      where: { id: body.id },
      data: { expiraEn: new Date(Date.now() - 1000) },
    });
    await invitar().expect(201);
    expect((await invitaciones()).map((i) => i.estado).sort()).toEqual([
      'EXPIRADA',
      'PENDIENTE',
    ]);
  });

  it('no reenvía una revocada ni una que no existe', async () => {
    const { body } = await invitar().expect(201);
    await prisma.invitacion.update({
      where: { id: body.id },
      data: { estado: 'REVOCADA' },
    });
    await post(dueno, `invitaciones/${body.id}/reenvio`).expect(409);
    await post(dueno, 'invitaciones/no-es-un-id/reenvio').expect(404);
    expect(enviar).toHaveBeenCalledTimes(1);
  });

  it('lista las enviadas con su estado, fecha de envío y quién invitó', async () => {
    const ids: Record<string, string> = {};
    for (const nombre of ['pendiente', 'aceptada', 'vencida', 'revocada']) {
      const { body } = await invitar({ email: `${nombre}${DOMINIO}` }).expect(
        201,
      );
      ids[nombre] = body.id;
    }
    await request(app.getHttpServer())
      .post('/api/invitaciones/aceptacion/cuenta-nueva')
      .send({ token: tokenDelCorreo(1), nombre: 'Ana', password })
      .expect(201);
    await vencer(ids.vencida);
    await post(dueno, `invitaciones/${ids.revocada}/revocacion`).expect(200);

    const { body } = await listar().expect(200);
    // La última enviada va primero.
    expect(
      body.map((i: { email: string; estado: string }) => [i.email, i.estado]),
    ).toEqual([
      [`revocada${DOMINIO}`, 'REVOCADA'],
      [`vencida${DOMINIO}`, 'EXPIRADA'],
      [`aceptada${DOMINIO}`, 'ACEPTADA'],
      [`pendiente${DOMINIO}`, 'PENDIENTE'],
    ]);
    expect(body[3]).toMatchObject({
      rol: { nombre: 'Empleado' },
      invitadoPor: { nombre: 'dueno' },
    });
    expect(Date.now() - Date.parse(body[3].enviadaEn)).toBeLessThan(HORA);
    for (const { tokenHash } of await invitaciones()) {
      expect(JSON.stringify(body)).not.toContain(tokenHash);
    }
  });

  it('al reenviar una vencida vuelve a quedar pendiente con otro enlace', async () => {
    // Vencida por fecha, y también ya marcada como expirada en la base.
    for (const estado of ['PENDIENTE', 'EXPIRADA'] as const) {
      const email = `${estado.toLowerCase()}${DOMINIO}`;
      const { body } = await invitar({ email }).expect(201);
      const anterior = tokenDelCorreo(enviar.mock.calls.length - 1);
      const hace4Dias = new Date(Date.now() - 96 * HORA);
      await prisma.invitacion.update({
        where: { id: body.id },
        data: {
          estado,
          enviadaEn: hace4Dias,
          expiraEn: new Date(hace4Dias.getTime() + 72 * HORA),
        },
      });

      const res = await post(dueno, `invitaciones/${body.id}/reenvio`).expect(
        200,
      );
      expect(res.body.estado).toBe('PENDIENTE');
      expect(Date.now() - Date.parse(res.body.enviadaEn)).toBeLessThan(HORA);
      await consultar(anterior).expect(410);
      await consultar(tokenDelCorreo(enviar.mock.calls.length - 1)).expect(200);
    }
  });

  it('no reenvía una vencida si ya hay otra pendiente para ese correo', async () => {
    const { body: vencida } = await invitar().expect(201);
    await vencer(vencida.id);
    const { body: nueva } = await invitar().expect(201);
    const res = await post(dueno, `invitaciones/${vencida.id}/reenvio`).expect(
      409,
    );
    expect(res.body).toMatchObject({
      codigo: 'INVITACION_PENDIENTE',
      invitacion: { id: nueva.id },
    });
    expect(enviar).toHaveBeenCalledTimes(2);
  });

  it('al revocar una pendiente el enlace deja de funcionar y se puede invitar de nuevo', async () => {
    const { body } = await invitar().expect(201);
    await consultar(tokenDelCorreo(0)).expect(200);
    const res = await post(dueno, `invitaciones/${body.id}/revocacion`).expect(
      200,
    );
    expect(res.body).toMatchObject({ id: body.id, estado: 'REVOCADA' });

    expect((await consultar(tokenDelCorreo(0)).expect(410)).body.codigo).toBe(
      'INVITACION_REVOCADA',
    );
    await request(app.getHttpServer())
      .post('/api/invitaciones/aceptacion/cuenta-nueva')
      .send({ token: tokenDelCorreo(0), nombre: 'Ana', password })
      .expect(410);
    await post(dueno, `invitaciones/${body.id}/revocacion`).expect(409);
    await invitar().expect(201);
  });

  it('no se puede revocar una aceptada ni una vencida', async () => {
    const { body: aceptada } = await invitar().expect(201);
    await request(app.getHttpServer())
      .post('/api/invitaciones/aceptacion/cuenta-nueva')
      .send({ token: tokenDelCorreo(0), nombre: 'Ana', password })
      .expect(201);
    const res = await post(
      dueno,
      `invitaciones/${aceptada.id}/revocacion`,
    ).expect(409);
    expect(res.body.message).toBe(
      'Esa invitación ya fue aceptada. Para quitarle el acceso, desactivá el usuario.',
    );
    await post(dueno, `invitaciones/${aceptada.id}/reenvio`).expect(409);

    const email = `vencida${DOMINIO}`;
    const { body: vencida } = await invitar({ email }).expect(201);
    await vencer(vencida.id);
    await post(dueno, `invitaciones/${vencida.id}/revocacion`).expect(409);
    await post(dueno, 'invitaciones/no-es-un-id/revocacion').expect(404);
    const estados = (await invitaciones()).map((i) => i.estado);
    expect(estados).toEqual(['ACEPTADA', 'PENDIENTE']);
  });

  it('nadie invita con un rol que tenga más permisos que el propio', async () => {
    const admin = await crearUsuario('admin', 'ADMINISTRADOR');
    await invitar({ rolId: roles.ADMINISTRADOR }, admin).expect(201);
    const [{ id }] = await invitaciones();

    // Al rol de quien invita le falta un permiso que Encargado sí tiene.
    const rol = await prisma.rol.create({
      data: { negocioId, nombre: 'Recursos humanos' },
    });
    const permisos = await prisma.permiso.findMany({
      where: {
        codigo: {
          in: [
            'usuarios.ver',
            'usuarios.gestionar',
            'productos.ver',
            'stock.ver',
          ],
        },
      },
    });
    await prisma.rolPermiso.createMany({
      data: permisos.map((p) => ({
        rolId: rol.id,
        permisoId: p.id,
        negocioId,
      })),
    });
    await prisma.usuario.update({
      where: { email: `admin${DOMINIO}` },
      data: { rolId: rol.id },
    });

    const email = `otra${DOMINIO}`;
    const res = await invitar({ email, rolId: roles.ENCARGADO }, admin).expect(
      403,
    );
    expect(res.body.message).toBe(
      'No podés invitar con un rol que tenga más permisos que el tuyo',
    );
    await post(admin, `invitaciones/${id}/reenvio`).expect(403);
    await post(admin, `invitaciones/${id}/revocacion`).expect(403);
    await invitar({ email, rolId: roles.EMPLEADO }, admin).expect(201);
  });

  it('sin permiso para gestionar usuarios no se puede invitar ni ver las invitaciones', async () => {
    const encargado = await crearUsuario('encargado', 'ENCARGADO');
    const { body } = await invitar().expect(201);
    for (const pedido of [
      invitar({}, encargado),
      listar(encargado),
      post(encargado, `invitaciones/${body.id}/reenvio`),
      post(encargado, `invitaciones/${body.id}/revocacion`),
    ]) {
      const res = await pedido.expect(403);
      expect(res.body.codigo).toBe('SIN_PERMISO');
    }
  });

  it('solo está disponible en el plan Completo', async () => {
    const { body } = await invitar().expect(201);
    for (const plan of ['BASICO', 'INTERMEDIO']) {
      await ponerPlan(plan);
      const res = await invitar({ email: `otra${DOMINIO}` }).expect(403);
      expect(res.body).toMatchObject({
        codigo: 'FUNCION_NO_INCLUIDA',
        planRequerido: { codigo: 'COMPLETO' },
      });
      await post(dueno, `invitaciones/${body.id}/reenvio`).expect(403);
      await post(dueno, `invitaciones/${body.id}/revocacion`).expect(403);
      await listar().expect(403);
    }
    expect(enviar).toHaveBeenCalledTimes(1);
  });

  it('no mezcla empresas', async () => {
    const { body } = await invitar().expect(201);
    const otro = await registrar('ajeno');
    const otraId = await crearEmpresa(otro, 'Otra');
    await prisma.suscripcion.update({
      where: { negocioId: otraId },
      data: { plan: { connect: { codigo: 'COMPLETO' } } },
    });
    const ajena = await prisma.sucursal.findFirstOrThrow({
      where: { negocioId: otraId },
    });
    const rolAjeno = await prisma.rol.findFirstOrThrow({
      where: { negocioId: otraId, clave: 'EMPLEADO' },
    });
    const email = `otra${DOMINIO}`;
    await invitar({ email, sucursalIds: [ajena.id] }).expect(400);
    await invitar({ email, rolId: rolAjeno.id }).expect(404);
    await post(otro, `invitaciones/${body.id}/reenvio`).expect(404);
    await post(otro, `invitaciones/${body.id}/revocacion`).expect(404);
    expect((await listar(otro).expect(200)).body).toEqual([]);

    // La base tampoco lo permite.
    await expect(
      prisma.invitacionSucursal.create({
        data: { invitacionId: body.id, sucursalId: ajena.id, negocioId },
      }),
    ).rejects.toMatchObject({ code: 'P2003' });
  });

  it('si el correo no sale, avisa y se puede volver a intentar', async () => {
    enviar.mockRejectedValueOnce(new Error('SMTP caído'));
    const res = await invitar().expect(503);
    expect(res.body.codigo).toBe('CORREO_NO_ENVIADO');
    expect(await invitaciones()).toEqual([]);
    const { body } = await invitar().expect(201);

    // En un reenvío la invitación sigue pendiente.
    enviar.mockRejectedValueOnce(new Error('SMTP caído'));
    await post(dueno, `invitaciones/${body.id}/reenvio`).expect(503);
    await post(dueno, `invitaciones/${body.id}/reenvio`).expect(200);
  });
});
