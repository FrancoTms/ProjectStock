import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { cargarPlanes } from './../src/planes/cargar-planes.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { AccesoSucursalesService } from './../src/sucursales/acceso-sucursales.service.js';
import { borrarEmpresas } from './borrar-empresas.js';
import { borrarUsuarios } from './borrar-usuarios.js';
import { verificarCorreo } from './verificar-correo.js';

describe('Usuarios por sucursal (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let acceso: AccesoSucursalesService;

  const DOMINIO = '@usuarios-sucursales-e2e.test';
  const SUFIJO = ' usuarios-sucursales-e2e';
  const password = 'Segura123';

  let dueno: string;
  let negocioId: string;
  let roles: Record<string, string>;
  let suc: Record<string, string>;

  const servidor = () => request(app.getHttpServer());
  const como = (token: string) => ({
    get: (url: string) =>
      servidor().get(url).set('Authorization', `Bearer ${token}`),
    post: (url: string) =>
      servidor().post(url).set('Authorization', `Bearer ${token}`),
    put: (url: string) =>
      servidor().put(url).set('Authorization', `Bearer ${token}`),
  });
  const ingresar = async (email: string) =>
    (
      await servidor()
        .post('/api/auth/login')
        .send({ email, password })
        .expect(200)
    ).body.token as string;
  const crearSucursal = async (nombre: string) =>
    (await como(dueno).post('/api/sucursales').send({ nombre }).expect(201))
      .body.id as string;
  // Alta por el administrador, como en la pantalla de usuarios.
  const crearUsuario = async (nombre: string, clave: string) => {
    const email = `${nombre}${DOMINIO}`;
    const res = await como(dueno)
      .post('/api/usuarios')
      .send({ nombre, email, password, rolId: roles[clave] })
      .expect(201);
    // Ya definió su contraseña (HU-01-13).
    await prisma.usuario.update({
      where: { email },
      data: { passwordInicial: false },
    });
    return { id: res.body.id as string, token: await ingresar(email) };
  };
  const asignar = (usuarioId: string, sucursalIds: string[]) =>
    como(dueno)
      .put(`/api/usuarios/${usuarioId}/sucursales`)
      .send({ sucursalIds });
  const nombresDe = (lista: { nombre: string }[]) => lista.map((s) => s.nombre);
  const limpiar = async () => {
    await borrarUsuarios(prisma, { email: { endsWith: DOMINIO } });
    await borrarEmpresas(prisma, { nombre: { endsWith: SUFIJO } });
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
    acceso = app.get(AccesoSucursalesService);
    await cargarPlanes(prisma);
  });

  beforeEach(async () => {
    await limpiar();
    const email = `dueno${DOMINIO}`;
    await servidor()
      .post('/api/auth/registro')
      .send({ nombre: 'Dueño', email, password })
      .expect(201);
    await verificarCorreo(prisma, email);
    dueno = await ingresar(email);
    const res = await como(dueno)
      .post('/api/empresas')
      .send({ nombre: `Cadena${SUFIJO}`, plan: 'BASICO' })
      .expect(201);
    negocioId = res.body.id;
    await prisma.suscripcion.update({
      where: { negocioId },
      data: { plan: { connect: { codigo: 'COMPLETO' } } },
    });
    const lista = await prisma.rol.findMany({ where: { negocioId } });
    roles = Object.fromEntries(lista.map((r) => [r.clave, r.id]));
    const principal = await prisma.sucursal.findFirstOrThrow({
      where: { negocioId },
    });
    suc = {
      centro: principal.id,
      norte: await crearSucursal('Norte'),
      sur: await crearSucursal('Sur'),
    };
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  it('un usuario nuevo arranca en la sucursal principal', async () => {
    const { id } = await crearUsuario('empleado', 'EMPLEADO');
    const res = await como(dueno).get('/api/usuarios').expect(200);
    const empleado = res.body.find((u: { id: string }) => u.id === id);
    expect(empleado.sucursales).toEqual([
      { id: suc.centro, nombre: 'Casa central' },
    ]);
  });

  it('el administrador le asigna varias sucursales y solo ve esas', async () => {
    const empleado = await crearUsuario('empleado', 'EMPLEADO');
    const res = await asignar(empleado.id, [suc.norte, suc.sur]).expect(200);
    expect(nombresDe(res.body.sucursales)).toEqual(['Norte', 'Sur']);

    const mias = await como(empleado.token)
      .get('/api/sucursales/mias')
      .expect(200);
    expect(nombresDe(mias.body)).toEqual(['Norte', 'Sur']);
    await acceso.exigir(empleado.id, suc.norte);
    await expect(acceso.exigir(empleado.id, suc.centro)).rejects.toMatchObject({
      response: { codigo: 'SIN_ACCESO_SUCURSAL' },
    });
  });

  it('el Dueño y los administradores acceden a todas sin asignación', async () => {
    let mias = await como(dueno).get('/api/sucursales/mias').expect(200);
    expect(nombresDe(mias.body)).toEqual(['Casa central', 'Norte', 'Sur']);

    const admin = await crearUsuario('admin', 'ADMINISTRADOR');
    mias = await como(admin.token).get('/api/sucursales/mias').expect(200);
    expect(nombresDe(mias.body)).toEqual(['Casa central', 'Norte', 'Sur']);
    await acceso.exigir(admin.id, suc.sur);

    const res = await asignar(admin.id, [suc.norte]).expect(400);
    expect(res.body.message).toBe(
      'Los administradores acceden a todas las sucursales: no hace falta asignarlas',
    );
  });

  it('al quitarle una sucursal pierde el acceso en el pedido siguiente', async () => {
    const encargado = await crearUsuario('encargado', 'ENCARGADO');
    await asignar(encargado.id, [suc.norte, suc.sur]).expect(200);
    await acceso.exigir(encargado.id, suc.sur);

    await asignar(encargado.id, [suc.norte]).expect(200);
    const mias = await como(encargado.token)
      .get('/api/sucursales/mias')
      .expect(200);
    expect(nombresDe(mias.body)).toEqual(['Norte']);
    await expect(acceso.exigir(encargado.id, suc.sur)).rejects.toMatchObject({
      status: 403,
    });
  });

  it('una sucursal desactivada no se puede usar ni asignar', async () => {
    const empleado = await crearUsuario('empleado', 'EMPLEADO');
    await asignar(empleado.id, [suc.norte, suc.sur]).expect(200);
    await prisma.sucursal.update({
      where: { id: suc.sur },
      data: { activa: false },
    });
    const mias = await como(empleado.token)
      .get('/api/sucursales/mias')
      .expect(200);
    expect(nombresDe(mias.body)).toEqual(['Norte']);
    const res = await asignar(empleado.id, [suc.sur]).expect(400);
    expect(res.body.message).toBe(
      'Alguna de las sucursales elegidas no existe o está inactiva',
    );
  });

  it('valida la asignación', async () => {
    const empleado = await crearUsuario('empleado', 'EMPLEADO');
    let res = await asignar(empleado.id, []).expect(400);
    expect(res.body.message).toContain('Elegí al menos una sucursal');
    await asignar(empleado.id, ['no-es-un-id']).expect(400);

    // Sucursal de otra empresa.
    const email = `otro${DOMINIO}`;
    await servidor()
      .post('/api/auth/registro')
      .send({ nombre: 'Otro', email, password })
      .expect(201);
    await verificarCorreo(prisma, email);
    const otra = await como(await ingresar(email))
      .post('/api/empresas')
      .send({ nombre: `Otra${SUFIJO}`, plan: 'BASICO' })
      .expect(201);
    const ajena = await prisma.sucursal.findFirstOrThrow({
      where: { negocioId: otra.body.id },
    });
    res = await asignar(empleado.id, [ajena.id]).expect(400);
    expect(res.body.message).toBe(
      'Alguna de las sucursales elegidas no existe o está inactiva',
    );
    await expect(acceso.exigir(empleado.id, ajena.id)).rejects.toMatchObject({
      status: 403,
    });

    // Repetidas cuentan una vez.
    res = await asignar(empleado.id, [suc.norte, suc.norte]).expect(200);
    expect(nombresDe(res.body.sucursales)).toEqual(['Norte']);
  });

  it('nadie se asigna a sí mismo ni cambia las del Dueño', async () => {
    const duenoId = (
      await prisma.usuario.findUniqueOrThrow({
        where: { email: `dueno${DOMINIO}` },
      })
    ).id;
    await asignar(duenoId, [suc.norte]).expect(400);

    const admin = await crearUsuario('admin', 'ADMINISTRADOR');
    await como(admin.token)
      .put(`/api/usuarios/${duenoId}/sucursales`)
      .send({ sucursalIds: [suc.norte] })
      .expect(409);
  });

  it('sin permiso no se asignan sucursales', async () => {
    const empleado = await crearUsuario('empleado', 'EMPLEADO');
    const otro = await crearUsuario('otro-empleado', 'EMPLEADO');
    await como(empleado.token)
      .put(`/api/usuarios/${otro.id}/sucursales`)
      .send({ sucursalIds: [suc.norte] })
      .expect(403);
  });
});
