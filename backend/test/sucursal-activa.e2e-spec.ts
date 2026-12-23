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

describe('Sucursal activa (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let acceso: AccesoSucursalesService;

  const DOMINIO = '@sucursal-activa-e2e.test';
  const SUFIJO = ' sucursal-activa-e2e';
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

  const activa = (token: string) =>
    como(token).get('/api/sucursales/activa').expect(200);
  const elegir = (token: string, sucursalId: string | null) =>
    como(token).put('/api/sucursales/activa').send({ sucursalId });

  it('el administrador arranca viendo todas y elige una', async () => {
    let res = await activa(dueno);
    expect(res.body.sucursal).toBeNull();
    expect(res.body.puedeVerTodas).toBe(true);
    expect(nombresDe(res.body.disponibles)).toEqual([
      'Casa central',
      'Norte',
      'Sur',
    ]);

    res = await elegir(dueno, suc.norte).expect(200);
    expect(res.body.sucursal).toEqual({
      id: suc.norte,
      nombre: 'Norte',
      esPrincipal: false,
      soloConsulta: false,
    });

    // Al volver a ingresar se abre la última utilizada.
    const otraSesion = await ingresar(`dueno${DOMINIO}`);
    res = await activa(otraSesion);
    expect(res.body.sucursal.nombre).toBe('Norte');

    res = await elegir(dueno, null).expect(200);
    expect(res.body.sucursal).toBeNull();
  });

  it('con "todas" se consulta pero no se registran operaciones', async () => {
    const duenoId = (
      await prisma.usuario.findUniqueOrThrow({
        where: { email: `dueno${DOMINIO}` },
      })
    ).id;
    expect(await acceso.paraConsultar(duenoId)).toHaveLength(3);
    await expect(acceso.paraOperar(duenoId)).rejects.toMatchObject({
      status: 400,
      response: { codigo: 'ELEGIR_SUCURSAL' },
    });

    await elegir(dueno, suc.sur).expect(200);
    expect(await acceso.paraConsultar(duenoId)).toEqual([suc.sur]);
    expect(await acceso.paraOperar(duenoId)).toBe(suc.sur);
  });

  it('el empleado elige solo entre sus sucursales', async () => {
    const empleado = await crearUsuario('empleado', 'EMPLEADO');
    await asignar(empleado.id, [suc.norte, suc.sur]).expect(200);

    let res = await activa(empleado.token);
    expect(res.body.puedeVerTodas).toBe(false);
    expect(res.body.sucursal.nombre).toBe('Norte');
    expect(nombresDe(res.body.disponibles)).toEqual(['Norte', 'Sur']);

    res = await elegir(empleado.token, null).expect(400);
    expect(res.body.message).toBe('Elegí una de tus sucursales');
    res = await elegir(empleado.token, suc.centro).expect(403);
    expect(res.body.codigo).toBe('SIN_ACCESO_SUCURSAL');

    await elegir(empleado.token, suc.sur).expect(200);
    expect(await acceso.paraOperar(empleado.id)).toBe(suc.sur);

    // Si le quitan la elegida, pasa a la que le queda.
    await asignar(empleado.id, [suc.norte]).expect(200);
    res = await activa(empleado.token);
    expect(res.body.sucursal.nombre).toBe('Norte');
  });

  it('con una sola sucursal se selecciona sola', async () => {
    const empleado = await crearUsuario('empleado', 'EMPLEADO');
    const res = await activa(empleado.token);
    expect(res.body).toEqual({
      sucursal: {
        id: suc.centro,
        nombre: 'Casa central',
        esPrincipal: true,
        soloConsulta: false,
      },
      disponibles: [
        {
          id: suc.centro,
          nombre: 'Casa central',
          esPrincipal: true,
          soloConsulta: false,
        },
      ],
      puedeVerTodas: false,
    });
    expect(await acceso.paraOperar(empleado.id)).toBe(suc.centro);
  });

  it('si la elegida se desactiva, el administrador vuelve a ver todas', async () => {
    await elegir(dueno, suc.sur).expect(200);
    await prisma.sucursal.update({
      where: { id: suc.sur },
      data: { activa: false },
    });
    const res = await activa(dueno);
    expect(res.body.sucursal).toBeNull();
    expect(nombresDe(res.body.disponibles)).toEqual(['Casa central', 'Norte']);
  });

  it('valida la sucursal elegida', async () => {
    let res = await elegir(dueno, 'no-es-un-id').expect(400);
    expect(res.body.message).toContain('Elegí una sucursal válida');
    res = await como(dueno).put('/api/sucursales/activa').send({}).expect(400);
  });
});
