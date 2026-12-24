import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { CorreoService } from './../src/correo/correo.service.js';
import { Prisma } from './../src/generated/prisma/client.js';
import { cargarPlanes } from './../src/planes/cargar-planes.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { borrarEmpresas } from './borrar-empresas.js';
import { borrarUsuarios } from './borrar-usuarios.js';
import { verificarCorreo } from './verificar-correo.js';

describe('Primeros pasos de la empresa (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@primeros-pasos-e2e.test';
  const SUFIJO = ' primeros-pasos-e2e';
  const password = 'Segura123';

  let dueno: string;
  let negocioId: string;

  const pedir = (
    metodo: 'get' | 'post' | 'patch',
    token: string,
    url: string,
    datos?: object,
  ) =>
    request(app.getHttpServer())
      [metodo](`/api/${url}`)
      .set('Authorization', `Bearer ${token}`)
      .send(datos);
  const pasos = async (token = dueno) =>
    (await pedir('get', token, 'empresas/actual/primeros-pasos').expect(200))
      .body;
  const registrar = async (nombre: string) => {
    const email = `${nombre}${DOMINIO}`;
    await request(app.getHttpServer())
      .post('/api/auth/registro')
      .send({ nombre, email, password })
      .expect(201);
    await verificarCorreo(prisma, email);
    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email, password })
      .expect(200);
    return res.body.token as string;
  };
  const crearEmpresa = async (token: string, nombre: string) =>
    (
      await pedir('post', token, 'empresas', {
        nombre: `${nombre}${SUFIJO}`,
        plan: 'BASICO',
      }).expect(201)
    ).body.id as string;
  const ponerPlan = (codigo: string) =>
    prisma.suscripcion.update({
      where: { negocioId },
      data: { plan: { connect: { codigo } } },
    });
  const rol = (clave: string) =>
    prisma.rol.findFirstOrThrow({ where: { negocioId, clave } });
  const invitar = async () => {
    const [{ id: rolId }, sucursal] = await Promise.all([
      rol('EMPLEADO'),
      prisma.sucursal.findFirstOrThrow({ where: { negocioId } }),
    ]);
    const res = await pedir('post', dueno, 'invitaciones', {
      email: `invitada${DOMINIO}`,
      rolId,
      sucursalIds: [sucursal.id],
    }).expect(201);
    return res.body.id as string;
  };
  const limpiar = async () => {
    await prisma.invitacion.deleteMany({
      where: { email: { endsWith: DOMINIO } },
    });
    await borrarUsuarios(prisma, { email: { endsWith: DOMINIO } });
    await borrarEmpresas(prisma, { nombre: { endsWith: SUFIJO } });
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(CorreoService)
      .useValue({ enviar: vi.fn().mockResolvedValue(undefined) })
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
    await limpiar();
    dueno = await registrar('dueno');
    negocioId = await crearEmpresa(dueno, 'Almacén');
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  it('en el plan Básico, sucursales y usuarios no están incluidos', async () => {
    expect(await pasos()).toEqual({
      datos: 'PENDIENTE',
      sucursales: 'NO_INCLUIDO',
      productos: 'PROXIMAMENTE',
      usuarios: 'NO_INCLUIDO',
    });
  });

  it('en el Intermedio se pueden sumar usuarios, pero no sucursales', async () => {
    await ponerPlan('INTERMEDIO');
    expect(await pasos()).toMatchObject({
      sucursales: 'NO_INCLUIDO',
      usuarios: 'PENDIENTE',
    });
    await pedir('post', dueno, 'usuarios', {
      nombre: 'Personal',
      email: `personal${DOMINIO}`,
      password,
      rolId: (await rol('EMPLEADO')).id,
    }).expect(201);
    expect(await pasos()).toMatchObject({ usuarios: 'COMPLETADO' });
  });

  it('los datos se completan con razón social, CUIT y condición de IVA', async () => {
    const editar = (datos: object) =>
      pedir('patch', dueno, 'empresas/actual', datos).expect(200);
    await editar({ razonSocial: 'Pepe SRL', cuit: '30712345671' });
    expect((await pasos()).datos).toBe('PENDIENTE');
    await editar({ condicionIva: 'MONOTRIBUTO' });
    expect((await pasos()).datos).toBe('COMPLETADO');
    await editar({ cuit: '' });
    expect((await pasos()).datos).toBe('PENDIENTE');
  });

  it('crear una sucursal lo completa, aunque después baje de plan', async () => {
    await ponerPlan('COMPLETO');
    expect((await pasos()).sucursales).toBe('PENDIENTE');
    await pedir('post', dueno, 'sucursales', { nombre: 'Norte' }).expect(201);
    expect((await pasos()).sucursales).toBe('COMPLETADO');
    await ponerPlan('BASICO');
    expect((await pasos()).sucursales).toBe('COMPLETADO');
  });

  it('una invitación vigente completa el paso; una vencida, no', async () => {
    await ponerPlan('COMPLETO');
    const id = await invitar();
    expect((await pasos()).usuarios).toBe('COMPLETADO');
    await prisma.invitacion.update({
      where: { id },
      data: { expiraEn: new Date(Date.now() - 1000) },
    });
    expect((await pasos()).usuarios).toBe('PENDIENTE');
  });

  it('lo que hace otra empresa no cuenta', async () => {
    await ponerPlan('COMPLETO');
    await pedir('post', dueno, 'sucursales', { nombre: 'Norte' }).expect(201);
    await invitar();
    const otro = await registrar('otro');
    await crearEmpresa(otro, 'Kiosco');
    expect(await pasos(otro)).toMatchObject({
      sucursales: 'NO_INCLUIDO',
      usuarios: 'NO_INCLUIDO',
    });
  });

  it('no los ve quien no administra la empresa ni quien no tiene una', async () => {
    const empleado = await registrar('empleado');
    const url = 'empresas/actual/primeros-pasos';
    await pedir('get', empleado, url).expect(403);
    await prisma.usuario.update({
      where: { email: `empleado${DOMINIO}` },
      data: { negocioId, rolId: (await rol('EMPLEADO')).id },
    });
    const res = await pedir('get', empleado, url).expect(403);
    expect(res.body.codigo).toBe('SIN_PERMISO');
  });

  // Si falla: ya hay una tabla de productos. Sumala a
  // EmpresasService.primerosPasos(), probá el paso con datos reales y sacá este test.
  it('todavía no hay una tabla de productos para completar ese paso', () => {
    const deProductos = Object.keys(Prisma.ModelName).filter((modelo) =>
      modelo.startsWith('Producto'),
    );
    expect(deProductos).toEqual([]);
  });
});
