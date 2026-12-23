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

describe('Administración de usuarios (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@usuarios-e2e.test';
  const SUFIJO = ' usuarios-e2e';
  const password = 'Segura123';
  const otra = 'Distinta456';

  let dueno: string;
  let negocioId: string;
  let roles: Record<string, string>;

  const servidor = () => request(app.getHttpServer());
  const como = (token: string) => ({
    get: (url: string) =>
      servidor().get(`/api${url}`).set('Authorization', `Bearer ${token}`),
    post: (url: string) =>
      servidor().post(`/api${url}`).set('Authorization', `Bearer ${token}`),
    patch: (url: string) =>
      servidor().patch(`/api${url}`).set('Authorization', `Bearer ${token}`),
  });
  const login = (nombre: string, clave = password) =>
    servidor()
      .post('/api/auth/login')
      .send({ email: `${nombre}${DOMINIO}`, password: clave });
  const ingresar = async (nombre: string, clave = password) =>
    (await login(nombre, clave).expect(200)).body.token as string;
  // Como si ya hubiera cambiado la contraseña inicial (HU-01-13).
  const yaDefinioSuPassword = (nombre: string) =>
    prisma.usuario.update({
      where: { email: `${nombre}${DOMINIO}` },
      data: { passwordInicial: false },
    });
  const cambiarPlan = (codigo: string) =>
    prisma.suscripcion.update({
      where: { negocioId },
      data: { plan: { connect: { codigo } } },
    });
  const crear = (nombre: string, clave: string, extra: object = {}) =>
    como(dueno)
      .post('/usuarios')
      .send({
        nombre,
        email: `${nombre}${DOMINIO}`,
        password,
        rolId: roles[clave],
        ...extra,
      });
  const crearEmpresa = async (token: string, nombre: string) => {
    const res = await como(token)
      .post('/empresas')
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
  const registrar = async (nombre: string) => {
    await servidor()
      .post('/api/auth/registro')
      .send({ nombre, email: `${nombre}${DOMINIO}`, password })
      .expect(201);
    await verificarCorreo(prisma, `${nombre}${DOMINIO}`);
    return ingresar(nombre);
  };
  const idDe = async (nombre: string) =>
    (
      await prisma.usuario.findUniqueOrThrow({
        where: { email: `${nombre}${DOMINIO}` },
      })
    ).id;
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

  it('en Básico no se pueden crear usuarios y se ofrece mejorar el plan', async () => {
    const res = await crear('empleado', 'EMPLEADO').expect(403);
    expect(res.body).toMatchObject({
      codigo: 'LIMITE_ALCANZADO',
      recurso: 'usuarios',
      planRequerido: { codigo: 'INTERMEDIO' },
    });
    expect(await prisma.usuario.count({ where: { negocioId } })).toBe(1);
  });

  describe('plan Intermedio', () => {
    beforeEach(() => cambiarPlan('INTERMEDIO'));

    it('crea una única cuenta de empleado, compartida', async () => {
      const res = await crear('local', 'EMPLEADO').expect(201);
      expect(res.body).toMatchObject({
        nombre: 'local',
        email: `local${DOMINIO}`,
        activo: true,
        esCompartida: true,
        rol: { clave: 'EMPLEADO' },
      });
      expect(res.body).not.toHaveProperty('passwordHash');
      // Queda en la sucursal principal y puede ingresar.
      expect(
        await prisma.usuarioSucursal.count({
          where: { usuarioId: res.body.id },
        }),
      ).toBe(1);
      await ingresar('local');

      const otro = await crear('otro', 'EMPLEADO').expect(403);
      expect(otro.body).toMatchObject({ codigo: 'LIMITE_ALCANZADO' });
    });

    it('no admite otro administrador ni el rol Encargado', async () => {
      const admin = await crear('admin', 'ADMINISTRADOR').expect(403);
      expect(admin.body).toMatchObject({ recurso: 'administradores' });
      const encargado = await crear('enc', 'ENCARGADO').expect(403);
      expect(encargado.body).toMatchObject({ codigo: 'FUNCION_NO_INCLUIDA' });
    });

    it('la cuenta compartida no cambia su correo ni su contraseña', async () => {
      await crear('local', 'EMPLEADO').expect(201);
      const local = await ingresar('local');

      const correo = await como(local)
        .patch('/perfil')
        .send({ email: `nuevo${DOMINIO}` })
        .expect(403);
      expect(correo.body.message).toMatch(/lo hace el administrador/);
      await como(local)
        .patch('/perfil/password')
        .send({ passwordActual: password, passwordNueva: otra })
        .expect(403);
      // El nombre sí.
      await como(local).patch('/perfil').send({ nombre: 'Caja' }).expect(200);

      const me = await como(local).get('/auth/me').expect(200);
      expect(me.body.esCompartida).toBe(true);
    });

    it('el administrador cambia la contraseña compartida y cierra las sesiones', async () => {
      await crear('local', 'EMPLEADO').expect(201);
      const local = await ingresar('local');
      await como(dueno)
        .patch(`/usuarios/${await idDe('local')}/password`)
        .send({ password: otra })
        .expect(204);

      await como(local).get('/auth/me').expect(401);
      await login('local').expect(401);
      await ingresar('local', otra);
    });

    it('la cuenta compartida no puede recuperar la contraseña por correo', async () => {
      await crear('local', 'EMPLEADO').expect(201);
      await servidor()
        .post('/api/auth/recuperacion')
        .send({ email: `local${DOMINIO}` })
        .expect(202);
      await new Promise((listo) => setTimeout(listo, 300));
      expect(
        await prisma.recuperacionPassword.count({
          where: { usuarioId: await idDe('local') },
        }),
      ).toBe(0);
    });
  });

  describe('plan Completo', () => {
    beforeEach(() => cambiarPlan('COMPLETO'));

    it('cada uno tiene su propia cuenta, con varios administradores', async () => {
      for (const [nombre, clave] of [
        ['admin1', 'ADMINISTRADOR'],
        ['admin2', 'ADMINISTRADOR'],
        ['encargado', 'ENCARGADO'],
        ['empleado1', 'EMPLEADO'],
        ['empleado2', 'EMPLEADO'],
      ]) {
        const res = await crear(nombre, clave).expect(201);
        expect(res.body.esCompartida).toBe(false);
      }
      const lista = await como(dueno).get('/usuarios').expect(200);
      expect(lista.body).toHaveLength(6);
      expect(lista.body[0]).toEqual(
        expect.objectContaining({
          nombre: expect.any(String),
          email: expect.any(String),
          activo: true,
          rol: expect.objectContaining({ nombre: expect.any(String) }),
        }),
      );
      // Un empleado con cuenta propia sí cambia su contraseña.
      const empleado = await ingresar('empleado1');
      await como(empleado)
        .patch('/perfil/password')
        .send({ passwordActual: password, passwordNueva: otra })
        .expect(204);
    });

    it('valida el alta y no crea nada si hay un error', async () => {
      await crear('x', 'EMPLEADO', { password: 'corta' }).expect(400);
      await crear('x', 'EMPLEADO', { email: 'no-es-correo' }).expect(400);
      await crear('x', 'DUENO').expect(400);
      await crear('x', 'EMPLEADO', { rolId: 'no-es-un-id' }).expect(400);
      await crear('x', 'EMPLEADO', { negocioId: 'otro' }).expect(400);
      const repetido = await crear('dueno', 'EMPLEADO').expect(409);
      expect(repetido.body.message).toMatch(/ya existe una cuenta/i);
      expect(await prisma.usuario.count({ where: { negocioId } })).toBe(1);
    });

    it('edita los datos de otro usuario', async () => {
      await crear('empleado', 'EMPLEADO').expect(201);
      await crear('otro', 'EMPLEADO').expect(201);
      const id = await idDe('empleado');

      const res = await como(dueno)
        .patch(`/usuarios/${id}`)
        .send({ nombre: 'Beto', apellido: 'Gómez', email: `beto${DOMINIO}` })
        .expect(200);
      expect(res.body).toMatchObject({
        nombre: 'Beto',
        apellido: 'Gómez',
        email: `beto${DOMINIO}`,
      });
      await ingresar('beto');

      await como(dueno)
        .patch(`/usuarios/${id}`)
        .send({ email: `otro${DOMINIO}` })
        .expect(409);
      await como(dueno)
        .patch(`/usuarios/${id}`)
        .send({ nombre: '' })
        .expect(400);
    });

    it('desactiva y reactiva: el desactivado no puede ingresar', async () => {
      await crear('empleado', 'EMPLEADO').expect(201);
      const empleado = await ingresar('empleado');
      const id = await idDe('empleado');

      const baja = await como(dueno)
        .patch(`/usuarios/${id}/estado`)
        .send({ activo: false })
        .expect(200);
      expect(baja.body.activo).toBe(false);
      await como(empleado).get('/auth/me').expect(401);
      await login('empleado').expect(403);

      await como(dueno)
        .patch(`/usuarios/${id}/estado`)
        .send({ activo: true })
        .expect(200);
      await ingresar('empleado');
    });

    it('al reactivar vuelve a ocupar lugar en el plan', async () => {
      await crear('empleado', 'EMPLEADO').expect(201);
      const id = await idDe('empleado');
      await como(dueno)
        .patch(`/usuarios/${id}/estado`)
        .send({ activo: false })
        .expect(200);
      // Desactivado no ocupa lugar: en Intermedio entra otro.
      await cambiarPlan('INTERMEDIO');
      await crear('nuevo', 'EMPLEADO').expect(201);
      const res = await como(dueno)
        .patch(`/usuarios/${id}/estado`)
        .send({ activo: true })
        .expect(403);
      expect(res.body).toMatchObject({ codigo: 'LIMITE_ALCANZADO' });
    });

    it('nadie se gestiona a sí mismo ni toca la cuenta del Dueño', async () => {
      await crear('admin', 'ADMINISTRADOR').expect(201);
      await yaDefinioSuPassword('admin');
      const admin = await ingresar('admin');
      const yo = await idDe('admin');
      const idDueno = await idDe('dueno');

      for (const [url, body] of [
        [`/usuarios/${yo}/estado`, { activo: false }],
        [`/usuarios/${yo}`, { nombre: 'Yo' }],
        [`/usuarios/${yo}/password`, { password: otra }],
      ] as const) {
        const res = await como(admin).patch(url).send(body).expect(400);
        expect(res.body.message).toMatch(/Mi perfil/);
      }
      await como(dueno)
        .patch(`/usuarios/${idDueno}/estado`)
        .send({ activo: false })
        .expect(400);
      for (const [url, body] of [
        [`/usuarios/${idDueno}/estado`, { activo: false }],
        [`/usuarios/${idDueno}`, { nombre: 'Otro' }],
        [`/usuarios/${idDueno}/password`, { password: otra }],
      ] as const) {
        await como(admin).patch(url).send(body).expect(409);
      }
      expect(
        (await prisma.usuario.findUniqueOrThrow({ where: { id: idDueno } }))
          .activo,
      ).toBe(true);
    });

    it('sin permiso no se gestionan usuarios', async () => {
      await crear('empleado', 'EMPLEADO').expect(201);
      await yaDefinioSuPassword('empleado');
      const empleado = await ingresar('empleado');
      const res = await como(empleado)
        .post('/usuarios')
        .send({
          nombre: 'x',
          email: `x${DOMINIO}`,
          password,
          rolId: roles.EMPLEADO,
        })
        .expect(403);
      expect(res.body.codigo).toBe('SIN_PERMISO');
      await como(empleado).get('/usuarios').expect(403);
    });

    it('no alcanza usuarios de otra empresa', async () => {
      const ajeno = await registrar('ajeno');
      const otraEmpresa = await crearEmpresa(ajeno, 'Almacén');
      const idAjeno = await idDe('ajeno');

      await como(dueno)
        .patch(`/usuarios/${idAjeno}`)
        .send({ nombre: 'x' })
        .expect(404);
      await como(dueno)
        .patch(`/usuarios/${idAjeno}/estado`)
        .send({ activo: false })
        .expect(404);
      await crear('x', 'EMPLEADO', {
        rolId: otraEmpresa.roles.EMPLEADO,
      }).expect(404);
      const lista = await como(dueno).get('/usuarios').expect(200);
      expect(lista.body.map((u: { email: string }) => u.email)).toEqual([
        `dueno${DOMINIO}`,
      ]);
    });
  });
});
