import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { TODOS_LOS_PERMISOS } from './../src/permisos/catalogo.js';
import { cargarPlanes } from './../src/planes/cargar-planes.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { borrarEmpresas } from './borrar-empresas.js';
import { borrarUsuarios } from './borrar-usuarios.js';
import { verificarCorreo } from './verificar-correo.js';

const ordenar = (lista: (string | null)[]) =>
  [...lista].sort((a, b) => (a ?? '').localeCompare(b ?? ''));

describe('Roles y permisos (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@permisos-e2e.test';
  const SUFIJO = ' permisos-e2e';
  const password = 'Segura123';

  let dueno: string;
  let negocioId: string;
  let roles: Record<string, string>;

  const servidor = () => request(app.getHttpServer());
  const como = (token: string) => ({
    get: (url: string) =>
      servidor().get(url).set('Authorization', `Bearer ${token}`),
    patch: (url: string) =>
      servidor().patch(url).set('Authorization', `Bearer ${token}`),
    post: (url: string) =>
      servidor().post(url).set('Authorization', `Bearer ${token}`),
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
  const idDe = (nombre: string) =>
    prisma.usuario
      .findUniqueOrThrow({ where: { email: `${nombre}${DOMINIO}` } })
      .then((u) => u.id);
  // Lo hará el alta de usuarios (HU-01-08): por ahora se arma en la base.
  const sumarALaEmpresa = async (nombre: string, clave = 'EMPLEADO') => {
    const token = await registrar(nombre);
    await prisma.usuario.update({
      where: { email: `${nombre}${DOMINIO}` },
      data: { negocioId, rolId: roles[clave] },
    });
    return token;
  };
  const cambiarPlan = (codigo: string) =>
    prisma.suscripcion.update({
      where: { negocioId },
      data: { plan: { connect: { codigo } } },
    });
  const crearEmpresa = async (token: string, nombre: string) => {
    const res = await como(token)
      .post('/api/empresas')
      .send({ nombre: `${nombre}${SUFIJO}`, plan: 'BASICO' })
      .expect(201);
    const lista = await prisma.rol.findMany({
      where: { negocioId: res.body.id },
    });
    return {
      negocioId: res.body.id as string,
      roles: Object.fromEntries(lista.map((r) => [r.clave, r.id])),
    };
  };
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
    ({ negocioId, roles } = await crearEmpresa(dueno, 'Kiosco'));
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  it('la empresa nace con los cuatro roles de sistema', async () => {
    const lista = await prisma.rol.findMany({
      where: { negocioId },
      include: { permisos: { include: { permiso: true } } },
    });
    const de = (clave: string) => lista.find((r) => r.clave === clave)!;
    expect(ordenar(lista.map((r) => r.clave))).toEqual([
      'ADMINISTRADOR',
      'DUENO',
      'EMPLEADO',
      'ENCARGADO',
    ]);
    expect(lista.every((r) => r.esSistema)).toBe(true);
    expect(de('DUENO').esAdministrador).toBe(true);
    expect(de('ADMINISTRADOR').esAdministrador).toBe(true);
    expect(de('EMPLEADO').esAdministrador).toBe(false);
    expect(
      ordenar(de('EMPLEADO').permisos.map((rp) => rp.permiso.codigo)),
    ).toEqual(['productos.ver', 'stock.ver']);
    expect(
      de('ADMINISTRADOR').permisos.map((rp) => rp.permiso.codigo),
    ).not.toContain('plan.gestionar');
  });

  it('el Dueño tiene todos los permisos', async () => {
    const res = await como(dueno).get('/api/permisos/mios').expect(200);
    expect(res.body.rol).toMatchObject({
      nombre: 'Dueño',
      clave: 'DUENO',
      esAdministrador: true,
    });
    expect(ordenar(res.body.permisos)).toEqual(ordenar(TODOS_LOS_PERMISOS));
  });

  it('sin empresa no hay rol, permisos ni plan', async () => {
    const token = await registrar('suelto');
    const res = await como(token).get('/api/permisos/mios').expect(200);
    expect(res.body).toEqual({ rol: null, permisos: [], plan: null });
  });

  // El menú (HU-01-25) pone candado a lo que el plan no incluye.
  it('informa las funciones del plan vigente', async () => {
    let res = await como(dueno).get('/api/permisos/mios').expect(200);
    expect(res.body.plan).toEqual({
      codigo: 'BASICO',
      nombre: 'Básico',
      funciones: [],
    });

    await cambiarPlan('COMPLETO');
    res = await como(dueno).get('/api/permisos/mios').expect(200);
    expect(res.body.plan.codigo).toBe('COMPLETO');
    expect(res.body.plan.funciones).toContain('REGISTRO_ACTIVIDAD');
  });

  it('el empleado no figura como administrador', async () => {
    const empleado = await sumarALaEmpresa('empleado');
    const res = await como(empleado).get('/api/permisos/mios').expect(200);
    expect(res.body.rol).toMatchObject({
      clave: 'EMPLEADO',
      esAdministrador: false,
    });
  });

  it('muestra los permisos agrupados por módulo', async () => {
    const res = await como(dueno).get('/api/permisos').expect(200);
    expect(res.body).toHaveLength(TODOS_LOS_PERMISOS.length);
    expect(new Set(res.body.map((p: { modulo: string }) => p.modulo))).toEqual(
      new Set(['Administración', 'Stock', 'Compra y venta', 'Clientes']),
    );
  });

  describe('roles disponibles según el plan', () => {
    const disponibles = async () => {
      const res = await como(dueno).get('/api/roles').expect(200);
      return ordenar(
        res.body
          .filter((r: { disponible: boolean }) => r.disponible)
          .map((r: { clave: string }) => r.clave),
      );
    };

    it('en Básico solo existe el Dueño', async () => {
      expect(await disponibles()).toEqual([]);
    });

    it('en Intermedio, el Dueño y un empleado', async () => {
      await cambiarPlan('INTERMEDIO');
      expect(await disponibles()).toEqual(['EMPLEADO']);
    });

    it('en Completo, administradores, encargados y empleados', async () => {
      await cambiarPlan('COMPLETO');
      expect(await disponibles()).toEqual([
        'ADMINISTRADOR',
        'EMPLEADO',
        'ENCARGADO',
      ]);
    });

    it('cuenta los usuarios de cada rol', async () => {
      const res = await como(dueno).get('/api/roles').expect(200);
      const duenoRol = res.body.find(
        (r: { clave: string }) => r.clave === 'DUENO',
      );
      expect(duenoRol).toMatchObject({ usuarios: 1, nombre: 'Dueño' });
      expect(duenoRol.permisos).toHaveLength(TODOS_LOS_PERMISOS.length);
    });
  });

  describe('acceso según el rol', () => {
    it('un empleado recibe acceso denegado y no se ejecuta la acción', async () => {
      await cambiarPlan('INTERMEDIO');
      const empleado = await sumarALaEmpresa('empleado');
      const res = await como(empleado).get('/api/roles').expect(403);
      expect(res.body).toMatchObject({
        codigo: 'SIN_PERMISO',
        permiso: 'usuarios.ver',
      });
      expect(res.body.message).toMatch(/No tenés permiso/);

      const otro = await sumarALaEmpresa('otro');
      await como(empleado)
        .patch(`/api/usuarios/${await idDe('otro')}/rol`)
        .send({ rolId: roles.ADMINISTRADOR })
        .expect(403);
      expect(
        (
          await prisma.usuario.findUniqueOrThrow({
            where: { id: await idDe('otro') },
          })
        ).rolId,
      ).toBe(roles.EMPLEADO);
      expect(otro).toBeTruthy();
    });

    it('un permiso sacado al rol rige en el pedido siguiente', async () => {
      const empleado = await sumarALaEmpresa('empleado');
      let res = await como(empleado).get('/api/permisos/mios').expect(200);
      expect(res.body.permisos).toContain('stock.ver');

      await prisma.rolPermiso.deleteMany({
        where: { rolId: roles.EMPLEADO, permiso: { codigo: 'stock.ver' } },
      });
      res = await como(empleado).get('/api/permisos/mios').expect(200);
      expect(res.body.permisos).toEqual(['productos.ver']);
    });
  });

  describe('asignar un rol', () => {
    const asignar = async (
      token: string,
      nombre: string,
      rolId: string,
      estado: number,
    ) =>
      como(token)
        .patch(`/api/usuarios/${await idDe(nombre)}/rol`)
        .send({ rolId })
        .expect(estado);

    it('en Completo pasa a un empleado a Encargado y rige de inmediato', async () => {
      await cambiarPlan('COMPLETO');
      const empleado = await sumarALaEmpresa('empleado');
      await como(empleado).get('/api/roles').expect(403);

      const res = await asignar(dueno, 'empleado', roles.ENCARGADO, 200);
      expect(res.body.rol).toMatchObject({
        clave: 'ENCARGADO',
        nombre: 'Encargado',
      });
      await como(empleado).get('/api/roles').expect(200);
    });

    it('rechaza el Encargado si el plan no lo incluye', async () => {
      await cambiarPlan('INTERMEDIO');
      await sumarALaEmpresa('empleado');
      const res = await asignar(dueno, 'empleado', roles.ENCARGADO, 403);
      expect(res.body).toMatchObject({
        codigo: 'FUNCION_NO_INCLUIDA',
        planRequerido: { codigo: 'COMPLETO' },
      });
    });

    it('rechaza un administrador de más para el plan', async () => {
      await cambiarPlan('INTERMEDIO');
      await sumarALaEmpresa('empleado');
      const res = await asignar(dueno, 'empleado', roles.ADMINISTRADOR, 403);
      expect(res.body).toMatchObject({
        codigo: 'LIMITE_ALCANZADO',
        recurso: 'administradores',
      });
    });

    it('no deja tocar al Dueño ni el propio rol, ni nombrar otro Dueño', async () => {
      await cambiarPlan('COMPLETO');
      const admin = await sumarALaEmpresa('admin', 'ADMINISTRADOR');
      await sumarALaEmpresa('empleado');

      await asignar(admin, 'dueno', roles.EMPLEADO, 409);
      await asignar(admin, 'admin', roles.EMPLEADO, 400);
      await asignar(dueno, 'empleado', roles.DUENO, 400);
      // El Administrador sí puede cambiar a otros.
      await asignar(admin, 'empleado', roles.ENCARGADO, 200);
    });

    it('lista los usuarios de la empresa con su rol', async () => {
      await cambiarPlan('INTERMEDIO');
      await sumarALaEmpresa('empleado');
      await registrar('ajeno');
      const res = await como(dueno).get('/api/usuarios').expect(200);
      expect(res.body).toEqual([
        expect.objectContaining({
          nombre: 'dueno',
          rol: expect.objectContaining({ clave: 'DUENO' }),
        }),
        expect.objectContaining({
          nombre: 'empleado',
          rol: expect.objectContaining({ clave: 'EMPLEADO' }),
        }),
      ]);
      expect(res.body[0]).not.toHaveProperty('passwordHash');
    });

    it('no ve usuarios ni roles de otra empresa', async () => {
      await cambiarPlan('COMPLETO');
      await sumarALaEmpresa('empleado');
      const ajeno = await registrar('ajeno');
      const otra = await crearEmpresa(ajeno, 'Almacén');

      await asignar(dueno, 'empleado', otra.roles.ADMINISTRADOR, 404);
      await asignar(dueno, 'ajeno', roles.EMPLEADO, 404);
      await como(dueno)
        .patch('/api/usuarios/no-es-un-id/rol')
        .send({ rolId: roles.EMPLEADO })
        .expect(404);
      await asignar(dueno, 'empleado', 'no-es-un-id', 400);
    });
  });
});
