import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { CorreoService } from './../src/correo/correo.service.js';
import {
  permisoIncompleto,
  ROLES_DE_SISTEMA,
  TODOS_LOS_PERMISOS,
} from './../src/permisos/catalogo.js';
import { cargarPlanes } from './../src/planes/cargar-planes.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { borrarEmpresas } from './borrar-empresas.js';
import { borrarUsuarios } from './borrar-usuarios.js';
import { verificarCorreo } from './verificar-correo.js';

type Metodo = 'get' | 'post' | 'patch' | 'delete';
type RolListado = {
  id: string;
  nombre: string;
  clave: string | null;
  permisos: string[];
  disponible: boolean;
};

describe('Roles personalizados (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@roles-e2e.test';
  const SUFIJO = ' roles-e2e';
  const password = 'Segura123';
  const INEXISTENTE = '00000000-0000-4000-8000-000000000000';

  let dueno: string;
  let negocioId: string;
  let roles: Record<string, string>;

  const pedir = (token: string, metodo: Metodo, url: string, datos?: object) =>
    request(app.getHttpServer())
      [metodo](`/api/${url}`)
      .set('Authorization', `Bearer ${token}`)
      .send(datos);
  const ingresar = async (email: string) =>
    (
      await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email, password })
        .expect(200)
    ).body.token as string;
  const registrar = async (nombre: string) => {
    const email = `${nombre}${DOMINIO}`;
    await request(app.getHttpServer())
      .post('/api/auth/registro')
      .send({ nombre, email, password })
      .expect(201);
    await verificarCorreo(prisma, email);
    return ingresar(email);
  };
  const crearEmpresa = async (token: string, nombre: string) => {
    const { id } = (
      await pedir(token, 'post', 'empresas', {
        nombre: `${nombre}${SUFIJO}`,
        plan: 'BASICO',
      }).expect(201)
    ).body as { id: string };
    const lista = await prisma.rol.findMany({ where: { negocioId: id } });
    return {
      negocioId: id,
      roles: Object.fromEntries(lista.map((r) => [r.clave, r.id])),
    };
  };
  const ponerPlan = (codigo: string, negocio = negocioId) =>
    prisma.suscripcion.update({
      where: { negocioId: negocio },
      data: { plan: { connect: { codigo } } },
    });
  const crearRol = async (nombre: string, permisos: string[], token = dueno) =>
    (await pedir(token, 'post', 'roles', { nombre, permisos }).expect(201))
      .body as RolListado;
  const crearUsuario = async (nombre: string, rolId: string) => {
    const email = `${nombre}${DOMINIO}`;
    const { id } = (
      await pedir(dueno, 'post', 'usuarios', {
        nombre,
        email,
        password,
        rolId,
      }).expect(201)
    ).body as { id: string };
    await prisma.usuario.update({
      where: { id },
      data: { passwordInicial: false },
    });
    return { id, email, token: await ingresar(email) };
  };
  const invitar = async (rolId: string) => {
    const { id: sucursalId } = await prisma.sucursal.findFirstOrThrow({
      where: { negocioId },
    });
    return (
      await pedir(dueno, 'post', 'invitaciones', {
        email: `invitada${DOMINIO}`,
        rolId,
        sucursalIds: [sucursalId],
      }).expect(201)
    ).body.id as string;
  };
  const listar = async (token = dueno) =>
    (await pedir(token, 'get', 'roles').expect(200)).body as RolListado[];
  const permisosDe = async (id: string) =>
    (await listar()).find((r) => r.id === id)!.permisos.toSorted();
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
      .useValue({ enviar: () => Promise.resolve() })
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
    ({ negocioId, roles } = await crearEmpresa(dueno, 'Kiosco'));
    await ponerPlan('COMPLETO');
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  describe('crear', () => {
    it('queda disponible para asignar y da solo sus permisos', async () => {
      const rol = await crearRol('  Cajero ', [
        'ventas.registrar',
        'caja.operar',
      ]);
      expect(rol).toMatchObject({
        nombre: 'Cajero',
        clave: null,
        esSistema: false,
        esAdministrador: false,
        disponible: true,
        usuarios: 0,
      });
      expect(await permisosDe(rol.id)).toEqual([
        'caja.operar',
        'ventas.registrar',
      ]);

      const { token } = await crearUsuario('cajero', rol.id);
      const mios = await pedir(token, 'get', 'permisos/mios').expect(200);
      expect(mios.body.rol).toMatchObject({ id: rol.id, nombre: 'Cajero' });
      expect(mios.body.permisos.toSorted()).toEqual([
        'caja.operar',
        'ventas.registrar',
      ]);
      await pedir(token, 'get', 'usuarios').expect(403);
    });

    it('no repite nombres en la empresa, sin distinguir mayúsculas ni acentos', async () => {
      await crearRol('Cajero', ['caja.operar']);
      for (const nombre of ['Cajero', 'CAJERO', 'Encargado', 'dueno']) {
        const res = await pedir(dueno, 'post', 'roles', {
          nombre,
          permisos: ['stock.ver'],
        }).expect(409);
        expect(res.body.codigo).toBe('NOMBRE_REPETIDO');
      }
      expect(await listar()).toHaveLength(5);
    });

    it('dos altas a la vez con el mismo nombre crean uno solo', async () => {
      const alta = () =>
        pedir(dueno, 'post', 'roles', {
          nombre: 'Cajero',
          permisos: ['caja.operar'],
        });
      const estados = (await Promise.all([alta(), alta()])).map(
        (r) => r.status,
      );
      expect(estados.toSorted((a, b) => a - b)).toEqual([201, 409]);
    });

    it('otra empresa puede usar el mismo nombre y no ve el rol', async () => {
      const rol = await crearRol('Cajero', ['caja.operar']);
      const ajeno = await registrar('ajeno');
      const otra = await crearEmpresa(ajeno, 'Almacén');
      await ponerPlan('COMPLETO', otra.negocioId);
      await crearRol('Cajero', ['stock.ver'], ajeno);

      expect((await listar(ajeno)).map((r) => r.id)).not.toContain(rol.id);
      await pedir(ajeno, 'patch', `roles/${rol.id}`, {
        nombre: 'Robado',
      }).expect(404);
      await pedir(ajeno, 'delete', `roles/${rol.id}`).expect(404);
      expect(await permisosDe(rol.id)).toEqual(['caja.operar']);
    });

    it.each([
      ['sin nombre', { permisos: ['stock.ver'] }],
      ['con el nombre vacío', { nombre: '  ', permisos: ['stock.ver'] }],
      [
        'con el nombre largo',
        { nombre: 'a'.repeat(51), permisos: ['stock.ver'] },
      ],
      ['sin permisos', { nombre: 'Cajero' }],
      ['con la lista vacía', { nombre: 'Cajero', permisos: [] }],
      ['con un permiso inventado', { nombre: 'Cajero', permisos: ['todo'] }],
      [
        'con permisos repetidos',
        { nombre: 'Cajero', permisos: ['stock.ver', 'stock.ver'] },
      ],
      [
        'queriendo ser administrador',
        { nombre: 'X', permisos: ['stock.ver'], esAdministrador: true },
      ],
    ])('rechaza un rol %s', async (_, datos) => {
      await pedir(dueno, 'post', 'roles', datos).expect(400);
      expect(await listar()).toHaveLength(4);
    });
  });

  // HU-02-46: uno solo no serviría, porque las pantallas y las rutas piden los dos.
  describe('permisos que necesitan otros', () => {
    it.each([
      ['productos.editar', ['productos.ver']],
      ['productos.desactivar', ['productos.ver']],
      ['categorias.gestionar', ['productos.ver']],
      ['costos.ver', ['productos.ver']],
      ['precios.editar', ['productos.ver', 'productos.editar']],
      ['stock.ajustar', ['stock.ver']],
      ['stock.transferir', ['stock.ver']],
      ['recuentos.aprobar', ['stock.ver', 'recuentos.hacer']],
    ])('%s no se guarda sin %j', async (permiso, necesarios) => {
      const rol = await crearRol('Repositor', ['caja.operar']);
      for (const falta of necesarios) {
        const permisos = [permiso, ...necesarios.filter((p) => p !== falta)];
        const alta = await pedir(dueno, 'post', 'roles', {
          nombre: 'Otro',
          permisos,
        }).expect(400);
        expect(alta.body.message).toMatch(/necesita también/);
        await pedir(dueno, 'patch', `roles/${rol.id}`, { permisos }).expect(
          400,
        );
      }
      expect(await permisosDe(rol.id)).toEqual(['caja.operar']);

      const completos = [permiso, ...necesarios];
      await pedir(dueno, 'patch', `roles/${rol.id}`, {
        permisos: completos,
      }).expect(200);
      expect(await permisosDe(rol.id)).toEqual(completos.toSorted());
    });

    it('los roles de sistema nacen con todos los que necesitan', () => {
      for (const { permisos } of ROLES_DE_SISTEMA) {
        expect(permisoIncompleto(permisos)).toBeUndefined();
      }
    });

    it('también para la cuenta de empleado del plan Intermedio', async () => {
      await ponerPlan('INTERMEDIO');
      await pedir(dueno, 'patch', `roles/${roles.EMPLEADO}`, {
        permisos: ['productos.ver', 'stock.ajustar'],
      }).expect(400);
      expect(await permisosDe(roles.EMPLEADO)).toEqual([
        'productos.ver',
        'stock.ver',
      ]);
    });
  });

  describe('editar', () => {
    it('cambia nombre y permisos, y rige en el pedido siguiente', async () => {
      const rol = await crearRol('Cajero', ['caja.operar']);
      const { token } = await crearUsuario('cajero', rol.id);
      const res = await pedir(dueno, 'patch', `roles/${rol.id}`, {
        nombre: 'Supervisor',
        descripcion: 'Cuida la caja',
        permisos: ['usuarios.ver'],
      }).expect(200);
      expect(res.body).toMatchObject({
        nombre: 'Supervisor',
        descripcion: 'Cuida la caja',
        permisos: ['usuarios.ver'],
        usuarios: 1,
      });
      await pedir(token, 'get', 'usuarios').expect(200);
    });

    it('sin permisos en el pedido, los conserva; vacíos, los rechaza', async () => {
      const rol = await crearRol('Cajero', ['caja.operar']);
      await pedir(dueno, 'patch', `roles/${rol.id}`, {
        nombre: 'cajero',
      }).expect(200);
      await pedir(dueno, 'patch', `roles/${rol.id}`, {
        permisos: [],
      }).expect(400);
      expect(await permisosDe(rol.id)).toEqual(['caja.operar']);
    });

    it('con un nombre repetido no cambia nada', async () => {
      await crearRol('Cajero', ['caja.operar']);
      const rol = await crearRol('Repositor', ['stock.ver']);
      await pedir(dueno, 'patch', `roles/${rol.id}`, {
        nombre: 'Cajero',
        permisos: ['stock.ver', 'stock.ajustar'],
      }).expect(409);
      expect(await permisosDe(rol.id)).toEqual(['stock.ver']);
    });

    it('dos ediciones a la vez no mezclan los permisos', async () => {
      const rol = await crearRol('Cajero', ['caja.operar']);
      const uno = ['stock.ver', 'stock.ajustar'].toSorted();
      const otro = ['stock.ver', 'clientes.ver'].toSorted();
      const res = await Promise.all(
        [uno, otro].map((permisos) =>
          pedir(dueno, 'patch', `roles/${rol.id}`, { permisos }),
        ),
      );
      expect(res.map((r) => r.status)).toEqual([200, 200]);
      expect([uno, otro]).toContainEqual(await permisosDe(rol.id));
    });

    it('el Dueño conserva siempre todos los permisos', async () => {
      await pedir(dueno, 'patch', `roles/${roles.DUENO}`, {
        permisos: ['stock.ver'],
      }).expect(409);
      expect(await permisosDe(roles.DUENO)).toEqual(
        TODOS_LOS_PERMISOS.toSorted(),
      );
    });

    it('de los demás roles de sistema solo cambia los permisos', async () => {
      await pedir(dueno, 'patch', `roles/${roles.ENCARGADO}`, {
        nombre: 'Jefe',
      }).expect(409);
      await pedir(dueno, 'patch', `roles/${roles.ENCARGADO}`, {
        permisos: ['stock.ver'],
      }).expect(200);
      expect(await permisosDe(roles.ENCARGADO)).toEqual(['stock.ver']);
    });

    it('un rol que no existe responde 404', async () => {
      for (const id of [INEXISTENTE, 'no-es-un-id']) {
        await pedir(dueno, 'patch', `roles/${id}`, { nombre: 'X' }).expect(404);
        await pedir(dueno, 'delete', `roles/${id}`).expect(404);
      }
    });
  });

  describe('eliminar', () => {
    it('elimina uno sin usar', async () => {
      const rol = await crearRol('Cajero', ['caja.operar']);
      await pedir(dueno, 'delete', `roles/${rol.id}`).expect(204);
      expect(await listar()).toHaveLength(4);
    });

    it('no elimina los de sistema', async () => {
      for (const id of Object.values(roles)) {
        await pedir(dueno, 'delete', `roles/${id}`).expect(409);
      }
      expect(await listar()).toHaveLength(4);
    });

    it('con usuarios, aun desactivados, hay que reasignarlos antes', async () => {
      const rol = await crearRol('Cajero', ['caja.operar']);
      const { id } = await crearUsuario('cajero', rol.id);
      await pedir(dueno, 'patch', `usuarios/${id}/estado`, {
        activo: false,
      }).expect(200);
      const res = await pedir(dueno, 'delete', `roles/${rol.id}`).expect(409);
      expect(res.body.codigo).toBe('ROL_EN_USO');
      expect(res.body.message).toMatch(/1 usuario /);

      await pedir(dueno, 'patch', `usuarios/${id}/rol`, {
        rolId: roles.EMPLEADO,
      }).expect(200);
      await pedir(dueno, 'delete', `roles/${rol.id}`).expect(204);
    });

    it('con una invitación pendiente no se elimina; cerrada, queda en el historial', async () => {
      const rol = await crearRol('Cajero', ['caja.operar']);
      const invitacion = await invitar(rol.id);
      const res = await pedir(dueno, 'delete', `roles/${rol.id}`).expect(409);
      expect(res.body.message).toMatch(/1 invitación pendiente/);

      await pedir(dueno, 'post', `invitaciones/${invitacion}/revocacion`);
      await pedir(dueno, 'delete', `roles/${rol.id}`).expect(204);
      const lista = await pedir(dueno, 'get', 'invitaciones').expect(200);
      expect(lista.body).toEqual([
        expect.objectContaining({
          id: invitacion,
          estado: 'REVOCADA',
          rol: { id: null, nombre: 'Cajero', esAdministrador: false },
        }),
      ]);
    });

    it('una invitación vencida no lo impide, pero ya no se reenvía', async () => {
      const rol = await crearRol('Cajero', ['caja.operar']);
      const id = await invitar(rol.id);
      await prisma.invitacion.update({
        where: { id },
        data: { expiraEn: new Date(Date.now() - 1000) },
      });
      await pedir(dueno, 'delete', `roles/${rol.id}`).expect(204);
      const res = await pedir(
        dueno,
        'post',
        `invitaciones/${id}/reenvio`,
      ).expect(409);
      expect(res.body.message).toMatch(/Cajero ya no existe/);
    });
  });

  describe('según el plan', () => {
    it('en Básico e Intermedio no hay roles personalizados', async () => {
      const rol = await crearRol('Cajero', ['caja.operar']);
      for (const plan of ['BASICO', 'INTERMEDIO']) {
        await ponerPlan(plan);
        const datos = { nombre: 'Otro', permisos: ['stock.ver'] };
        const respuestas = [
          await pedir(dueno, 'post', 'roles', datos),
          await pedir(dueno, 'patch', `roles/${rol.id}`, datos),
          await pedir(dueno, 'delete', `roles/${rol.id}`),
        ];
        for (const { status, body } of respuestas) {
          expect(status).toBe(403);
          expect(body).toMatchObject({
            codigo: 'FUNCION_NO_INCLUIDA',
            planRequerido: { codigo: 'COMPLETO' },
          });
        }
      }
    });

    it('en Intermedio se eligen los permisos del Empleado, y solo esos', async () => {
      await ponerPlan('INTERMEDIO');
      const permisos = ['productos.ver', 'ventas.registrar'];
      await pedir(dueno, 'patch', `roles/${roles.EMPLEADO}`, {
        permisos,
      }).expect(200);
      expect(await permisosDe(roles.EMPLEADO)).toEqual(permisos);
      await pedir(dueno, 'patch', `roles/${roles.ENCARGADO}`, {
        permisos,
      }).expect(403);
      await ponerPlan('BASICO');
      await pedir(dueno, 'patch', `roles/${roles.EMPLEADO}`, {
        permisos,
      }).expect(403);
    });
  });

  describe('según los permisos de quien lo hace', () => {
    it('sin roles.gestionar no crea, edita ni elimina', async () => {
      const rol = await crearRol('Cajero', ['caja.operar']);
      const { token } = await crearUsuario('encargado', roles.ENCARGADO);
      const datos = { nombre: 'Otro', permisos: ['stock.ver'] };
      for (const res of [
        await pedir(token, 'post', 'roles', datos),
        await pedir(token, 'patch', `roles/${rol.id}`, datos),
        await pedir(token, 'delete', `roles/${rol.id}`),
      ]) {
        expect(res.status).toBe(403);
        expect(res.body.permiso).toBe('roles.gestionar');
      }
    });

    it('el Administrador gestiona roles, pero no da permisos que no tiene', async () => {
      const { token } = await crearUsuario('admin', roles.ADMINISTRADOR);
      const rol = await crearRol('Cajero', ['caja.operar'], token);
      await pedir(token, 'post', 'roles', {
        nombre: 'Trampa',
        permisos: ['plan.gestionar'],
      }).expect(403);
      await pedir(token, 'patch', `roles/${rol.id}`, {
        permisos: ['caja.operar', 'plan.gestionar'],
      }).expect(403);
      expect(await permisosDe(rol.id)).toEqual(['caja.operar']);
    });

    it('nadie cambia su propio rol ni uno con más permisos', async () => {
      const superior = await crearRol('Socio', ['plan.gestionar']);
      const { token } = await crearUsuario('admin', roles.ADMINISTRADOR);
      await pedir(token, 'patch', `roles/${roles.ADMINISTRADOR}`, {
        permisos: ['stock.ver'],
      }).expect(400);
      await pedir(token, 'patch', `roles/${superior.id}`, {
        permisos: ['stock.ver'],
      }).expect(403);
      await pedir(token, 'delete', `roles/${superior.id}`).expect(403);
    });

    // Un rol propio puede gestionar usuarios sin ser administrador: no tiene
    // que servir para conseguir más permisos.
    it('gestionar usuarios no permite darse ni tomar más permisos', async () => {
      const rrhh = await crearRol('RRHH', [
        'usuarios.ver',
        'usuarios.gestionar',
        'productos.ver',
        'stock.ver',
      ]);
      const { token } = await crearUsuario('rrhh', rrhh.id);
      const admin = await crearUsuario('admin', roles.ADMINISTRADOR);
      const empleado = await crearUsuario('empleado', roles.EMPLEADO);

      await pedir(token, 'post', 'usuarios', {
        nombre: 'complice',
        email: `complice${DOMINIO}`,
        password,
        rolId: roles.ADMINISTRADOR,
      }).expect(403);
      await pedir(token, 'patch', `usuarios/${empleado.id}/rol`, {
        rolId: roles.ADMINISTRADOR,
      }).expect(403);
      await pedir(token, 'patch', `usuarios/${admin.id}/rol`, {
        rolId: roles.EMPLEADO,
      }).expect(403);
      await pedir(token, 'patch', `usuarios/${admin.id}/password`, {
        password: 'Robada123',
      }).expect(403);
      await pedir(token, 'patch', `usuarios/${admin.id}`, {
        email: `robado${DOMINIO}`,
      }).expect(403);
      await pedir(token, 'patch', `usuarios/${admin.id}/estado`, {
        activo: false,
      }).expect(403);
      await ingresar(admin.email);

      // Con quien tiene los mismos permisos o menos, sí.
      await pedir(token, 'patch', `usuarios/${empleado.id}/rol`, {
        rolId: rrhh.id,
      }).expect(200);
    });
  });
});
