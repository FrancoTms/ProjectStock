import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { cargarPlanes } from './../src/planes/cargar-planes.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { borrarEmpresas } from './borrar-empresas.js';
import { borrarUsuarios } from './borrar-usuarios.js';
import { verificarCorreo } from './verificar-correo.js';

describe('Sucursales (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@sucursales-e2e.test';
  const SUFIJO = ' sucursales-e2e';
  const password = 'Segura123';

  let dueno: string;
  let negocioId: string;

  const servidor = () => request(app.getHttpServer());
  const como = (token: string) => ({
    get: (url: string) =>
      servidor().get(url).set('Authorization', `Bearer ${token}`),
    post: (url: string) =>
      servidor().post(url).set('Authorization', `Bearer ${token}`),
    patch: (url: string) =>
      servidor().patch(url).set('Authorization', `Bearer ${token}`),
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
  const crearEmpresa = async (token: string, nombre: string) => {
    const res = await servidor()
      .post('/api/empresas')
      .set('Authorization', `Bearer ${token}`)
      .send({ nombre: `${nombre}${SUFIJO}`, plan: 'BASICO' })
      .expect(201);
    return res.body.id as string;
  };
  const cambiarPlan = (codigo: string) =>
    prisma.suscripcion.update({
      where: { negocioId },
      data: { plan: { connect: { codigo } } },
    });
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
    negocioId = await crearEmpresa(dueno, 'Ferretería');
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  it('lista la sucursal principal con sus usuarios y el máximo del plan', async () => {
    const res = await como(dueno).get('/api/sucursales').expect(200);
    expect(res.body).toEqual({
      maximo: 1,
      plan: 'Básico',
      sucursales: [
        expect.objectContaining({
          nombre: 'Casa central',
          direccion: null,
          telefono: null,
          esPrincipal: true,
          activa: true,
          usuarios: 1,
        }),
      ],
    });
  });

  it.each(['BASICO', 'INTERMEDIO'])(
    'el plan %s no permite sumar sucursales',
    async (codigo) => {
      await cambiarPlan(codigo);
      const res = await como(dueno)
        .post('/api/sucursales')
        .send({ nombre: 'Sucursal Norte' })
        .expect(403);
      expect(res.body.codigo).toBe('LIMITE_ALCANZADO');
      expect(res.body.message).toContain('plan Completo');
      expect(await prisma.sucursal.count({ where: { negocioId } })).toBe(1);
    },
  );

  describe('con el plan Completo', () => {
    beforeEach(() => cambiarPlan('COMPLETO'));

    it('crea una sucursal activa con sus datos', async () => {
      const res = await como(dueno)
        .post('/api/sucursales')
        .send({
          nombre: '  Sucursal Norte ',
          direccion: 'Av. Siempreviva 742',
          telefono: '011 4444-5555',
        })
        .expect(201);
      expect(res.body).toMatchObject({
        nombre: 'Sucursal Norte',
        direccion: 'Av. Siempreviva 742',
        telefono: '011 4444-5555',
        esPrincipal: false,
        activa: true,
        usuarios: 0,
      });

      const lista = await como(dueno).get('/api/sucursales').expect(200);
      expect(lista.body.maximo).toBeNull();
      expect(
        lista.body.sucursales.map((s: { nombre: string }) => s.nombre),
      ).toEqual(['Casa central', 'Sucursal Norte']);
    });

    it('no permite dos sucursales con el mismo nombre', async () => {
      const res = await como(dueno)
        .post('/api/sucursales')
        .send({ nombre: 'CASA CENTRAL' })
        .expect(409);
      expect(res.body.message).toBe(
        'Ya hay una sucursal con ese nombre en tu empresa',
      );

      const norte = await como(dueno)
        .post('/api/sucursales')
        .send({ nombre: 'Norte' })
        .expect(201);
      await como(dueno)
        .patch(`/api/sucursales/${norte.body.id}`)
        .send({ nombre: 'Casa Central' })
        .expect(409);
    });

    it('otra empresa puede usar el mismo nombre', async () => {
      const otro = await registrar('otro');
      await crearEmpresa(otro, 'Otra');
      const lista = await como(otro).get('/api/sucursales').expect(200);
      expect(lista.body.sucursales).toHaveLength(1);
      expect(lista.body.sucursales[0].nombre).toBe('Casa central');
    });
  });

  it('edita los datos sin cambiar el id ni la principal', async () => {
    const principal = await prisma.sucursal.findFirstOrThrow({
      where: { negocioId },
    });
    let res = await como(dueno)
      .patch(`/api/sucursales/${principal.id}`)
      .send({ nombre: 'Local Centro', direccion: 'San Martín 100' })
      .expect(200);
    expect(res.body).toMatchObject({
      id: principal.id,
      nombre: 'Local Centro',
      direccion: 'San Martín 100',
      esPrincipal: true,
    });

    res = await como(dueno)
      .patch(`/api/sucursales/${principal.id}`)
      .send({ direccion: '' })
      .expect(200);
    expect(res.body.direccion).toBeNull();
    expect(res.body.nombre).toBe('Local Centro');
  });

  it('valida los datos', async () => {
    const principal = await prisma.sucursal.findFirstOrThrow({
      where: { negocioId },
    });
    await cambiarPlan('COMPLETO');
    let res = await como(dueno).post('/api/sucursales').send({}).expect(400);
    expect(res.body.message).toContain(
      'El nombre de la sucursal es obligatorio',
    );
    res = await como(dueno)
      .patch(`/api/sucursales/${principal.id}`)
      .send({ nombre: '  ' })
      .expect(400);
    expect(res.body.message).toContain(
      'El nombre de la sucursal es obligatorio',
    );
    res = await como(dueno)
      .post('/api/sucursales')
      .send({ nombre: 'Norte', telefono: 'llamame' })
      .expect(400);
    expect(res.body.message[0]).toMatch(/^El teléfono/);
    // La principal y el estado se cambian en sus propias rutas (HU-01-21).
    await como(dueno)
      .patch(`/api/sucursales/${principal.id}`)
      .send({ esPrincipal: false })
      .expect(400);
  });

  it('sin permiso no se ven ni se gestionan', async () => {
    const token = await registrar('empleado');
    const rol = await prisma.rol.findFirstOrThrow({
      where: { negocioId, clave: 'EMPLEADO' },
    });
    await prisma.usuario.update({
      where: { email: `empleado${DOMINIO}` },
      data: { negocioId, rolId: rol.id },
    });
    const principal = await prisma.sucursal.findFirstOrThrow({
      where: { negocioId },
    });
    await como(token).get('/api/sucursales').expect(403);
    await como(token)
      .post('/api/sucursales')
      .send({ nombre: 'Norte' })
      .expect(403);
    await como(token)
      .patch(`/api/sucursales/${principal.id}`)
      .send({ nombre: 'Otro' })
      .expect(403);
  });

  it('la sucursal de otra empresa no se encuentra', async () => {
    const otro = await registrar('otro');
    const otraEmpresa = await crearEmpresa(otro, 'Otra');
    const ajena = await prisma.sucursal.findFirstOrThrow({
      where: { negocioId: otraEmpresa },
    });
    await como(dueno)
      .patch(`/api/sucursales/${ajena.id}`)
      .send({ nombre: 'Mía' })
      .expect(404);
    await como(dueno)
      .patch('/api/sucursales/no-es-un-id')
      .send({ nombre: 'Mía' })
      .expect(404);
    const sinCambios = await prisma.sucursal.findUniqueOrThrow({
      where: { id: ajena.id },
    });
    expect(sinCambios.nombre).toBe('Casa central');
  });
});
