import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { publicarAviso } from './../src/avisos/publicar-aviso.js';
import { cargarPlanes } from './../src/planes/cargar-planes.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { borrarEmpresas } from './borrar-empresas.js';
import { borrarUsuarios } from './borrar-usuarios.js';
import { verificarCorreo } from './verificar-correo.js';

type Aviso = { id: string; titulo: string; leido: boolean };

describe('Centro de notificaciones (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@avisos-e2e.test';
  const SUFIJO = ' avisos-e2e';
  const password = 'Segura123';

  let dueno: { id: string; token: string };
  let negocioId: string;
  let centro: string;
  let norte: string;

  const servidor = () => request(app.getHttpServer());
  const como = (token: string) => ({
    get: (url: string) =>
      servidor().get(`/api${url}`).set('Authorization', `Bearer ${token}`),
    post: (url: string) =>
      servidor().post(`/api${url}`).set('Authorization', `Bearer ${token}`),
    put: (url: string) =>
      servidor().put(`/api${url}`).set('Authorization', `Bearer ${token}`),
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
    const { id } = await prisma.usuario.findUniqueOrThrow({ where: { email } });
    return { id, token: res.body.token as string };
  };
  const crearEmpresa = async (token: string, nombre: string) => {
    const res = await como(token)
      .post('/empresas')
      .send({ nombre: `${nombre}${SUFIJO}`, plan: 'BASICO' })
      .expect(201);
    return res.body.id as string;
  };
  // Encargado con permiso para gestionar usuarios, en esas sucursales.
  const crearEncargado = async (nombre: string, sucursalIds: string[]) => {
    const cuenta = await registrar(nombre);
    const { id: rolId } = await prisma.rol.findFirstOrThrow({
      where: { negocioId, clave: 'ENCARGADO' },
    });
    const { id: permisoId } = await prisma.permiso.findUniqueOrThrow({
      where: { codigo: 'usuarios.gestionar' },
    });
    await prisma.rolPermiso.createMany({
      data: [{ rolId, permisoId, negocioId }],
      skipDuplicates: true,
    });
    await prisma.usuario.update({
      where: { id: cuenta.id },
      data: { negocioId, rolId },
    });
    await prisma.usuarioSucursal.createMany({
      data: sucursalIds.map((sucursalId) => ({
        usuarioId: cuenta.id,
        sucursalId,
        negocioId,
      })),
    });
    return cuenta;
  };
  // Todavía no hay avisos de stock: uno de usuarios alcanza para probar las
  // sucursales.
  const avisar = (titulo: string, extra: object = {}) =>
    publicarAviso(prisma, negocioId, {
      tipo: 'INVITACION_ACEPTADA',
      titulo,
      mensaje: 'Detalle del aviso',
      ...extra,
    });
  const listar = async (token: string, query = '') =>
    (await como(token).get(`/avisos${query}`).expect(200)).body as {
      avisos: Aviso[];
      hayMas: boolean;
    };
  const titulos = async (token: string) =>
    (await listar(token)).avisos.map((a) => a.titulo);
  const sinLeer = async (token: string) =>
    (await como(token).get('/avisos/sin-leer').expect(200)).body
      .cantidad as number;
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
    await cargarPlanes(prisma);
  });

  beforeEach(async () => {
    await limpiar();
    dueno = await registrar('dueno');
    negocioId = await crearEmpresa(dueno.token, 'Cadena');
    await prisma.suscripcion.update({
      where: { negocioId },
      data: { plan: { connect: { codigo: 'COMPLETO' } } },
    });
    centro = (await prisma.sucursal.findFirstOrThrow({ where: { negocioId } }))
      .id;
    norte = (
      await como(dueno.token)
        .post('/sucursales')
        .send({ nombre: 'Norte' })
        .expect(201)
    ).body.id;
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  it('cuenta los avisos sin leer y dice qué pantalla abre cada uno', async () => {
    expect(await sinLeer(dueno.token)).toBe(0);
    await avisar('General');
    await avisar('De Norte', { sucursalId: norte });
    expect(await sinLeer(dueno.token)).toBe(2);
    const { avisos, hayMas } = await listar(dueno.token);
    expect(hayMas).toBe(false);
    expect(avisos).toEqual([
      {
        id: expect.any(String),
        titulo: 'De Norte',
        mensaje: 'Detalle del aviso',
        sucursal: 'Norte',
        ruta: '/usuarios',
        creadoEn: expect.any(String),
        leido: false,
      },
      expect.objectContaining({ titulo: 'General', sucursal: null }),
    ]);
  });

  it('la lectura es de cada usuario', async () => {
    const encargado = await crearEncargado('encargado', [centro]);
    await avisar('Uno');
    const [{ id }] = (await listar(dueno.token)).avisos;
    await como(dueno.token).put(`/avisos/${id}/leido`).expect(204);
    await como(dueno.token).put(`/avisos/${id}/leido`).expect(204);

    expect(await sinLeer(dueno.token)).toBe(0);
    expect((await listar(dueno.token)).avisos[0].leido).toBe(true);
    expect(await sinLeer(encargado.token)).toBe(1);
  });

  it('marca todos como leídos, solo los propios', async () => {
    const encargado = await crearEncargado('encargado', [centro]);
    await avisar('Uno');
    await avisar('Dos');
    await como(dueno.token).put('/avisos/leidos').expect(204);
    expect(await sinLeer(dueno.token)).toBe(0);
    expect(await sinLeer(encargado.token)).toBe(2);
  });

  it('solo llegan los de las sucursales propias', async () => {
    const encargado = await crearEncargado('encargado', [centro]);
    await avisar('De Norte', { sucursalId: norte });
    await avisar('De Centro', { sucursalId: centro });
    expect(await titulos(encargado.token)).toEqual(['De Centro']);
    expect(await titulos(dueno.token)).toEqual(['De Centro', 'De Norte']);

    // Le quitan la sucursal: deja de verlo, también por su id.
    const [{ id }] = (await listar(encargado.token)).avisos;
    await prisma.usuarioSucursal.deleteMany({
      where: { usuarioId: encargado.id },
    });
    expect(await titulos(encargado.token)).toEqual([]);
    expect(await sinLeer(encargado.token)).toBe(0);
    await como(encargado.token).put(`/avisos/${id}/leido`).expect(404);
  });

  it('solo llegan los de los módulos con permiso', async () => {
    const encargado = await crearEncargado('encargado', [centro]);
    await avisar('Plan', { tipo: 'PLAN_CAMBIADO' });
    await avisar('Usuarios');
    expect(await titulos(encargado.token)).toEqual(['Usuarios']);
    expect(await titulos(dueno.token)).toEqual(['Usuarios', 'Plan']);

    await prisma.rolPermiso.deleteMany({
      where: { negocioId, permiso: { codigo: 'usuarios.gestionar' } },
    });
    expect(await titulos(encargado.token)).toEqual([]);
    expect(await sinLeer(encargado.token)).toBe(0);
  });

  it('no le llega a quien lo provocó ni a cuentas desactivadas', async () => {
    const encargado = await crearEncargado('encargado', [centro]);
    const inactivo = await crearEncargado('inactivo', [centro]);
    await prisma.usuario.update({
      where: { id: inactivo.id },
      data: { activo: false },
    });
    await avisar('Uno', { excepto: encargado.id });
    const recibieron = await prisma.avisoUsuario.findMany({
      where: { negocioId },
      select: { usuarioId: true },
    });
    expect(recibieron).toEqual([{ usuarioId: dueno.id }]);
  });

  it('trae los anteriores de a una página, sin repetir', async () => {
    for (let i = 1; i <= 23; i++) await avisar(`Aviso ${i}`);
    const primera = await listar(dueno.token);
    expect(primera.avisos).toHaveLength(20);
    expect(primera.hayMas).toBe(true);
    const segunda = await listar(
      dueno.token,
      `?antesDe=${primera.avisos[19].id}`,
    );
    expect(segunda.avisos).toHaveLength(3);
    expect(segunda.hayMas).toBe(false);
    const ids = [...primera.avisos, ...segunda.avisos].map((a) => a.id);
    expect(new Set(ids).size).toBe(23);
    await como(dueno.token).get('/avisos?antesDe=x').expect(400);
  });

  it('no se ven ni se tocan los de otra empresa', async () => {
    const otro = await registrar('otro');
    await crearEmpresa(otro.token, 'Otra');
    await avisar('Uno');
    const [{ id }] = (await listar(dueno.token)).avisos;
    expect(await titulos(otro.token)).toEqual([]);
    await como(otro.token).put(`/avisos/${id}/leido`).expect(404);
    await como(otro.token).put('/avisos/no-es-un-id/leido').expect(404);
    await como(otro.token).put('/avisos/leidos').expect(204);
    expect(await sinLeer(dueno.token)).toBe(1);

    await servidor().get('/api/avisos').expect(401);
    const sinEmpresa = await registrar('sin-empresa');
    await como(sinEmpresa.token).get('/avisos').expect(403);
  });

  // La campana se actualiza sola: no puede mantener viva una sesión sin uso.
  it('consultar la cantidad no renueva la sesión', async () => {
    const porVencer = new Date(Date.now() + 60_000);
    const vencimiento = async () =>
      (
        await prisma.sesion.findFirstOrThrow({
          where: { usuarioId: dueno.id },
        })
      ).expiraEn.getTime();
    await prisma.sesion.updateMany({
      where: { usuarioId: dueno.id },
      data: { expiraEn: porVencer },
    });
    await sinLeer(dueno.token);
    expect(await vencimiento()).toBe(porVencer.getTime());
    await listar(dueno.token);
    expect(await vencimiento()).toBeGreaterThan(porVencer.getTime());
  });
});
