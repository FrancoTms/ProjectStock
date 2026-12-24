import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { CorreoService } from './../src/correo/correo.service.js';
import { BajaPlanService } from './../src/planes/baja-plan.service.js';
import { EmpresasPlataformaService } from './../src/plataforma/empresas/empresas-plataforma.service.js';
import { cargarPlanes } from './../src/planes/cargar-planes.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { borrarEmpresas } from './borrar-empresas.js';
import { borrarUsuarios } from './borrar-usuarios.js';
import { verificarCorreo } from './verificar-correo.js';

type Registro = {
  id: string;
  autor: string;
  accion: string;
  modulo: string;
  entidad: string | null;
  cambios: {
    campo: string;
    nombre: string;
    antes: unknown;
    despues: unknown;
  }[];
  creadoEn: string;
};

describe('Registro de actividad (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@auditoria-e2e.test';
  const SUFIJO = ' auditoria-e2e';
  const password = 'Segura123';

  let dueno: { id: string; token: string };
  let negocioId: string;

  const servidor = () => request(app.getHttpServer());
  const como = (token: string) => {
    const pedir =
      (metodo: 'get' | 'post' | 'patch' | 'put' | 'delete') => (ruta: string) =>
        servidor()
          [metodo](`/api${ruta}`)
          .set('Authorization', `Bearer ${token}`);
    return {
      get: pedir('get'),
      post: pedir('post'),
      patch: pedir('patch'),
      put: pedir('put'),
      delete: pedir('delete'),
    };
  };
  const ingresar = async (email: string) => {
    const res = await servidor()
      .post('/api/auth/login')
      .send({ email, password })
      .expect(200);
    return res.body.token as string;
  };
  const registrar = async (nombre: string) => {
    const email = `${nombre}${DOMINIO}`;
    await servidor()
      .post('/api/auth/registro')
      .send({ nombre, email, password })
      .expect(201);
    const { id } = await verificarCorreo(prisma, email);
    return { id, token: await ingresar(email) };
  };
  const crearEmpresa = async (token: string, nombre: string) => {
    const res = await como(token)
      .post('/empresas')
      .send({ nombre: `${nombre}${SUFIJO}`, plan: 'BASICO' })
      .expect(201);
    return res.body.id as string;
  };
  const ponerPlan = (codigo: string, id = negocioId) =>
    prisma.suscripcion.update({
      where: { negocioId: id },
      data: { plan: { connect: { codigo } } },
    });
  const rolId = async (clave: string) =>
    (await prisma.rol.findFirstOrThrow({ where: { negocioId, clave } })).id;
  const crearUsuario = async (nombre: string, clave = 'EMPLEADO') => {
    const res = await como(dueno.token)
      .post('/usuarios')
      .send({
        nombre,
        email: `${nombre.toLowerCase()}${DOMINIO}`,
        password,
        rolId: await rolId(clave),
      })
      .expect(201);
    return res.body.id as string;
  };
  const crearSucursal = async (nombre: string) => {
    const res = await como(dueno.token)
      .post('/sucursales')
      .send({ nombre })
      .expect(201);
    return res.body.id as string;
  };
  const consultar = async (filtros: object = {}, token = dueno.token) =>
    (await como(token).get('/auditoria').query(filtros).expect(200)).body as {
      registros: Registro[];
      hayMas: boolean;
    };
  // El último registro, con los cambios resumidos: { campo: [antes, despues] }.
  const ultimo = async () => {
    const [registro] = (await consultar()).registros;
    const { autor, accion, modulo, entidad, cambios } = registro;
    return {
      autor,
      accion,
      modulo,
      entidad,
      cambios: Object.fromEntries(
        cambios.map((c) => [c.campo, [c.antes, c.despues]]),
      ),
    };
  };
  const cantidad = () => prisma.auditoria.count({ where: { negocioId } });
  const limpiar = async () => {
    await borrarUsuarios(prisma, { email: { endsWith: DOMINIO } });
    await borrarEmpresas(prisma, { nombre: { endsWith: SUFIJO } });
    await prisma.adminPlataforma.deleteMany({
      where: { email: `admin${DOMINIO}` },
    });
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
    dueno = await registrar('dora');
    negocioId = await crearEmpresa(dueno.token, 'Cadena');
    await ponerPlan('COMPLETO');
  });

  afterEach(() => vi.restoreAllMocks());

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  describe('qué se registra', () => {
    it('el alta de la empresa', async () => {
      expect(await ultimo()).toEqual({
        autor: 'dora',
        accion: 'Creó la empresa',
        modulo: 'Empresa',
        entidad: `Cadena${SUFIJO}`,
        cambios: { nombre: [null, `Cadena${SUFIJO}`] },
      });
    });

    it('los cambios sobre un usuario, con el valor anterior y el nuevo', async () => {
      const id = await crearUsuario('Juan');
      const deJuan = { autor: 'dora', modulo: 'Usuarios', entidad: 'Juan' };
      const email = `juan${DOMINIO}`;
      expect(await ultimo()).toEqual({
        ...deJuan,
        accion: 'Creó un usuario',
        cambios: {
          nombre: [null, 'Juan'],
          email: [null, email],
          rol: [null, 'Empleado'],
          sucursales: [null, ['Casa central']],
          activo: [null, true],
        },
      });

      const norte = await crearSucursal('Norte');
      const { patch, put } = como(dueno.token);
      const pasos: [() => request.Test, string, object][] = [
        [
          () =>
            put(`/usuarios/${id}/sucursales`).send({ sucursalIds: [norte] }),
          'Cambió las sucursales de un usuario',
          { sucursales: [['Casa central'], ['Norte']] },
        ],
        [
          () => patch(`/usuarios/${id}/estado`).send({ activo: false }),
          'Desactivó un usuario',
          { activo: [true, false] },
        ],
        [
          () => patch(`/usuarios/${id}/estado`).send({ activo: true }),
          'Reactivó un usuario',
          { activo: [false, true] },
        ],
        [
          () => patch(`/usuarios/${id}`).send({ apellido: 'Paz' }),
          'Editó los datos de un usuario',
          { apellido: [null, 'Paz'] },
        ],
      ];
      for (const [pedir, accion, cambios] of pasos) {
        await pedir().expect(200);
        expect(await ultimo()).toEqual({ ...deJuan, accion, cambios });
      }

      await patch(`/usuarios/${id}/rol`)
        .send({ rolId: await rolId('ENCARGADO') })
        .expect(200);
      expect(await ultimo()).toEqual({
        ...deJuan,
        entidad: 'Juan Paz',
        accion: 'Cambió el rol de un usuario',
        cambios: { rol: ['Empleado', 'Encargado'] },
      });
    });

    it('lo que cada uno cambia en su propio perfil', async () => {
      await como(dueno.token)
        .patch('/perfil')
        .send({ nombre: 'Dora', apellido: 'Gil' })
        .expect(200);
      expect(await ultimo()).toMatchObject({
        accion: 'Editó los datos de un usuario',
        cambios: { nombre: ['dora', 'Dora'], apellido: [null, 'Gil'] },
      });
    });

    it('los roles, también los eliminados', async () => {
      const { post, patch, delete: borrar } = como(dueno.token);
      const { body: rol } = await post('/roles')
        .send({ nombre: 'Cajero', permisos: ['ventas.registrar'] })
        .expect(201);
      const vender = 'Registrar ventas y cobros';
      const caja = 'Abrir y cerrar la caja';
      expect(await ultimo()).toEqual({
        autor: 'dora',
        accion: 'Creó un rol',
        modulo: 'Roles y permisos',
        entidad: 'Cajero',
        cambios: { nombre: [null, 'Cajero'], permisos: [null, [vender]] },
      });

      await patch(`/roles/${rol.id}`)
        .send({ permisos: ['ventas.registrar', 'caja.operar'] })
        .expect(200);
      expect(await ultimo()).toMatchObject({
        accion: 'Editó un rol',
        cambios: { permisos: [[vender], [caja, vender]] },
      });

      await borrar(`/roles/${rol.id}`).expect(204);
      expect(await ultimo()).toMatchObject({
        accion: 'Eliminó un rol',
        entidad: 'Cajero',
        cambios: { nombre: ['Cajero', null], permisos: [[caja, vender], null] },
      });
    });

    it('los datos, las preferencias y el logo de la empresa', async () => {
      const { patch, put, delete: borrar } = como(dueno.token);
      await patch('/empresas/actual')
        .send({ telefono: '11 4444-5555', razonSocial: 'Cadena SA' })
        .expect(200);
      expect(await ultimo()).toEqual({
        autor: 'dora',
        accion: 'Editó los datos de la empresa',
        modulo: 'Empresa',
        entidad: `Cadena${SUFIJO}`,
        cambios: {
          telefono: [null, '11 4444-5555'],
          razonSocial: [null, 'Cadena SA'],
        },
      });

      await patch('/empresas/actual/preferencias')
        .send({ moneda: 'USD', stockNegativo: 'NO_PERMITIR' })
        .expect(200);
      expect(await ultimo()).toMatchObject({
        accion: 'Cambió las preferencias de la empresa',
        cambios: { moneda: ['ARS', 'USD'] },
      });

      const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
      await put('/empresas/actual/logo')
        .attach('logo', png, 'logo.png')
        .expect(200);
      expect(await ultimo()).toMatchObject({
        accion: 'Cambió el logo',
        cambios: {},
      });
      await borrar('/empresas/actual/logo').expect(204);
      expect(await ultimo()).toMatchObject({ accion: 'Quitó el logo' });
      const antes = await cantidad();
      await borrar('/empresas/actual/logo').expect(204);
      expect(await cantidad()).toBe(antes);
    });

    it('las sucursales', async () => {
      const id = await crearSucursal('Norte');
      const base = { autor: 'dora', modulo: 'Sucursales', entidad: 'Norte' };
      expect(await ultimo()).toEqual({
        ...base,
        accion: 'Creó una sucursal',
        cambios: { nombre: [null, 'Norte'], activa: [null, true] },
      });
      const { patch, put } = como(dueno.token);
      await patch(`/sucursales/${id}`)
        .send({ direccion: 'Mitre 100' })
        .expect(200);
      expect(await ultimo()).toEqual({
        ...base,
        accion: 'Editó una sucursal',
        cambios: { direccion: [null, 'Mitre 100'] },
      });
      await patch(`/sucursales/${id}/estado`)
        .send({ activa: false })
        .expect(200);
      expect(await ultimo()).toEqual({
        ...base,
        accion: 'Desactivó una sucursal',
        cambios: { activa: [true, false] },
      });
      await patch(`/sucursales/${id}/estado`)
        .send({ activa: true })
        .expect(200);
      expect(await ultimo()).toMatchObject({ accion: 'Reactivó una sucursal' });
      await put(`/sucursales/${id}/principal`).expect(200);
      expect(await ultimo()).toEqual({
        ...base,
        accion: 'Cambió la sucursal principal',
        cambios: { principal: ['Casa central', 'Norte'] },
      });
    });

    it('las invitaciones: envío, reenvío, revocación y aceptación', async () => {
      const enviar = vi.spyOn(app.get(CorreoService), 'enviar');
      const { post } = como(dueno.token);
      const email = `iris${DOMINIO}`;
      const datos = {
        email,
        rolId: await rolId('ADMINISTRADOR'),
      };
      const { body } = await post('/invitaciones').send(datos).expect(201);
      const base = { autor: 'dora', modulo: 'Usuarios', entidad: email };
      const conRol = {
        rol: [null, 'Administrador'],
        sucursales: [null, ['Casa central']],
      };
      expect(await ultimo()).toEqual({
        ...base,
        accion: 'Envió una invitación',
        cambios: conRol,
      });
      await post(`/invitaciones/${body.id}/reenvio`);
      expect(await ultimo()).toEqual({
        ...base,
        accion: 'Reenvió una invitación',
        cambios: {},
      });
      await post(`/invitaciones/${body.id}/revocacion`);
      expect(await ultimo()).toMatchObject({ accion: 'Revocó una invitación' });

      await post('/invitaciones').send(datos).expect(201);
      const [, token] = /#(\S+)/.exec(enviar.mock.lastCall![0].texto)!;
      await servidor()
        .post('/api/invitaciones/aceptacion/cuenta-nueva')
        .send({ token, nombre: 'Iris', password })
        .expect(201);
      expect(await ultimo()).toEqual({
        ...base,
        autor: 'Iris',
        accion: 'Aceptó una invitación',
        cambios: { nombre: [null, 'Iris'], ...conRol },
      });
    });

    it('si el correo de la invitación no sale, no queda registro', async () => {
      const antes = await cantidad();
      vi.spyOn(app.get(CorreoService), 'enviar').mockRejectedValue(
        new Error('sin servidor'),
      );
      await como(dueno.token)
        .post('/invitaciones')
        .send({
          email: `iris${DOMINIO}`,
          rolId: await rolId('ADMINISTRADOR'),
        })
        .expect(503);
      expect(await cantidad()).toBe(antes);
    });

    it('los cambios de plan, con lo que dejaron afuera y lo que volvió', async () => {
      await crearUsuario('Juan', 'ENCARGADO');
      await crearSucursal('Norte');
      await como(dueno.token)
        .put('/plan/baja')
        .send({ plan: 'BASICO', usuarios: [], sucursales: [] })
        .expect(200);
      await prisma.suscripcion.update({
        where: { negocioId },
        data: { bajaAplicaEn: new Date(Date.now() - 1000) },
      });
      await app.get(BajaPlanService).aplicarVencidas();
      const { id: adminId } = await prisma.adminPlataforma.create({
        data: { email: `admin${DOMINIO}`, nombre: 'Admin', passwordHash: '-' },
      });
      await app
        .get(EmpresasPlataformaService)
        .cambiarPlan(negocioId, adminId, 'COMPLETO');

      const { registros } = await consultar({ accion: 'plan.cambiar' });
      expect(
        registros.map(({ autor, cambios }) => [
          autor,
          ...cambios.map((c) => [c.campo, c.antes, c.despues]),
        ]),
      ).toEqual([
        [
          'StockAI',
          ['plan', 'Básico', 'Completo'],
          ['cuentasReactivadas', null, ['Juan']],
          ['sucursalesRecuperadas', null, ['Norte']],
        ],
        [
          'StockAI',
          ['plan', 'Completo', 'Básico'],
          ['cuentasDesactivadas', null, ['Juan']],
          ['sucursalesSoloConsulta', null, ['Norte']],
        ],
      ]);
    });

    it('nada, si se guarda sin cambios o la operación se rechaza', async () => {
      const id = await crearUsuario('Juan');
      await crearUsuario('Eva');
      const antes = await cantidad();
      const { patch } = como(dueno.token);
      await patch(`/usuarios/${id}`).send({ nombre: 'Juan' }).expect(200);
      await patch(`/usuarios/${id}/estado`).send({ activo: true }).expect(200);
      await patch(`/usuarios/${id}`)
        .send({ email: `eva${DOMINIO}` })
        .expect(409);
      await patch(`/usuarios/${dueno.id}/estado`)
        .send({ activo: false })
        .expect(400);
      expect(await cantidad()).toBe(antes);
    });

    it('nunca contraseñas ni tokens', async () => {
      const enviar = vi.spyOn(app.get(CorreoService), 'enviar');
      const id = await crearUsuario('Juan');
      await como(dueno.token)
        .patch(`/usuarios/${id}/password`)
        .send({ password: 'OtraClave456' })
        .expect(204);
      expect(await ultimo()).toEqual({
        autor: 'dora',
        accion: 'Cambió la contraseña de un usuario',
        modulo: 'Usuarios',
        entidad: 'Juan',
        cambios: {},
      });
      await como(dueno.token)
        .post('/invitaciones')
        .send({
          email: `iris${DOMINIO}`,
          rolId: await rolId('ADMINISTRADOR'),
        })
        .expect(201);
      const [, token] = /#(\S+)/.exec(enviar.mock.lastCall![0].texto)!;
      const { passwordHash } = await prisma.usuario.findUniqueOrThrow({
        where: { id },
      });
      const { tokenHash } = await prisma.invitacion.findFirstOrThrow({
        where: { negocioId },
      });
      const todo = JSON.stringify(
        await prisma.auditoria.findMany({ where: { negocioId } }),
      );
      for (const secreto of [
        password,
        'OtraClave456',
        passwordHash,
        token,
        tokenHash,
      ]) {
        expect(todo).not.toContain(secreto);
      }
    });

    it('la cuenta compartida figura como "Empleado", aunque después deje de serlo', async () => {
      await ponerPlan('INTERMEDIO');
      const id = await crearUsuario('Mostrador');
      const token = await ingresar(`mostrador${DOMINIO}`);
      await como(token).patch('/perfil').send({ nombre: 'Caja 1' }).expect(200);
      await ponerPlan('COMPLETO');
      expect((await ultimo()).autor).toBe('Empleado');
      const { body } = await como(dueno.token)
        .get('/auditoria/filtros')
        .expect(200);
      expect(body.usuarios).toContainEqual({ id, nombre: 'Empleado' });

      await prisma.usuario.update({
        where: { id },
        data: { esCompartida: false },
      });
      expect((await ultimo()).autor).toBe('Empleado');
    });

    it('también en los planes que no incluyen la consulta', async () => {
      await ponerPlan('BASICO');
      const antes = await cantidad();
      await como(dueno.token)
        .patch('/empresas/actual')
        .send({ telefono: '11 4444-5555' })
        .expect(200);
      expect(await cantidad()).toBe(antes + 1);
      const res = await como(dueno.token).get('/auditoria').expect(403);
      expect(res.body).toMatchObject({
        codigo: 'FUNCION_NO_INCLUIDA',
        planRequerido: { codigo: 'COMPLETO' },
      });
      await como(dueno.token).get('/auditoria/filtros').expect(403);
    });
  });

  describe('consulta', () => {
    it('filtra por usuario, módulo y acción', async () => {
      await crearUsuario('Ada', 'ADMINISTRADOR');
      await prisma.usuario.update({
        where: { email: `ada${DOMINIO}` },
        data: { passwordInicial: false },
      });
      const ada = await ingresar(`ada${DOMINIO}`);
      const { id: adaId } = await prisma.usuario.findUniqueOrThrow({
        where: { email: `ada${DOMINIO}` },
      });
      await como(ada).post('/sucursales').send({ nombre: 'Sur' }).expect(201);
      await crearSucursal('Norte');
      const acciones = async (filtros: object) =>
        (await consultar(filtros)).registros.map((r) => [r.autor, r.accion]);

      const deAda = [['Ada', 'Creó una sucursal']];
      expect(await acciones({ usuario: adaId })).toEqual(deAda);
      expect(await acciones({ modulo: 'SUCURSALES' })).toEqual([
        ['dora', 'Creó una sucursal'],
        ...deAda,
      ]);
      expect(await acciones({ accion: 'usuario.crear' })).toEqual([
        ['dora', 'Creó un usuario'],
      ]);
      expect(await acciones({ usuario: adaId, modulo: 'USUARIOS' })).toEqual(
        [],
      );
      // Los filtros vacíos no filtran.
      expect(
        await acciones({ usuario: '', modulo: '', accion: '', desde: '' }),
      ).toHaveLength(4);
    });

    it('filtra por día, en la zona horaria de la empresa', async () => {
      await prisma.auditoria.deleteMany({ where: { negocioId } });
      const crear = (creadoEn: string) =>
        prisma.auditoria.create({
          data: {
            negocioId,
            autor: 'dora',
            accion: 'empresa.editar',
            entidad: creadoEn,
            cambios: [],
            creadoEn: new Date(creadoEn),
          },
        });
      // En Argentina (UTC-3), el 10 de marzo va de las 03:00 a las 02:59 UTC.
      await crear('2026-03-10T02:59:59.999Z');
      await crear('2026-03-10T03:00:00.000Z');
      await crear('2026-03-11T02:59:59.999Z');
      await crear('2026-03-11T03:00:00.000Z');
      const horas = async (filtros: object) =>
        (await consultar(filtros)).registros.map((r) => r.entidad);
      expect(await horas({ desde: '2026-03-10', hasta: '2026-03-10' })).toEqual(
        ['2026-03-11T02:59:59.999Z', '2026-03-10T03:00:00.000Z'],
      );
      expect(await horas({ desde: '2026-03-11' })).toEqual([
        '2026-03-11T03:00:00.000Z',
      ]);
      expect(await horas({ hasta: '2026-03-09' })).toEqual([
        '2026-03-10T02:59:59.999Z',
      ]);
    });

    it('trae de a una página, sin repetir ni saltear', async () => {
      await prisma.auditoria.deleteMany({ where: { negocioId } });
      const creadoEn = new Date();
      // Todos en el mismo instante: el orden igual tiene que ser estable.
      await prisma.auditoria.createMany({
        data: Array.from({ length: 65 }, (_, i) => ({
          negocioId,
          autor: 'dora',
          accion: 'empresa.editar',
          entidad: String(i),
          cambios: [],
          creadoEn,
        })),
      });
      const vistos: string[] = [];
      let antesDe: string | undefined;
      for (const esperados of [30, 30, 5]) {
        const { registros, hayMas } = await consultar({ antesDe });
        expect(registros).toHaveLength(esperados);
        expect(hayMas).toBe(esperados === 30);
        vistos.push(...registros.map((r) => r.id));
        antesDe = vistos.at(-1);
      }
      expect(new Set(vistos).size).toBe(65);
    });

    it('rechaza filtros inválidos', async () => {
      for (const filtros of [
        { usuario: 'x' },
        { desde: '2026-02-31' },
        { hasta: 'ayer' },
        { modulo: 'OTRO' },
        { accion: 'otra' },
        { negocioId },
      ]) {
        await como(dueno.token).get('/auditoria').query(filtros).expect(400);
      }
    });

    it('hace falta el permiso, que de entrada solo tiene el Dueño', async () => {
      await crearUsuario('Ada', 'ADMINISTRADOR');
      await prisma.usuario.update({
        where: { email: `ada${DOMINIO}` },
        data: { passwordInicial: false },
      });
      const ada = await ingresar(`ada${DOMINIO}`);
      const res = await como(ada).get('/auditoria').expect(403);
      expect(res.body.codigo).toBe('SIN_PERMISO');

      const { id: permisoId } = await prisma.permiso.findUniqueOrThrow({
        where: { codigo: 'auditoria.ver' },
      });
      await prisma.rolPermiso.create({
        data: { rolId: await rolId('ADMINISTRADOR'), permisoId, negocioId },
      });
      await como(ada).get('/auditoria').expect(200);
    });

    it('no muestra la actividad de otra empresa', async () => {
      const otro = await registrar('omar');
      const otraId = await crearEmpresa(otro.token, 'Otra');
      await ponerPlan('COMPLETO', otraId);
      const [ajeno] = (await consultar({}, otro.token)).registros;
      expect(ajeno.entidad).toBe(`Otra${SUFIJO}`);
      const { registros } = await consultar();
      expect(registros.map((r) => r.entidad)).toEqual([`Cadena${SUFIJO}`]);
      expect((await consultar({ usuario: otro.id })).registros).toEqual([]);
      expect((await consultar({ antesDe: ajeno.id })).registros).toEqual([]);
    });

    it('los registros no se pueden editar ni borrar', async () => {
      const [{ id }] = (await consultar()).registros;
      const { patch, put, delete: borrar } = como(dueno.token);
      for (const pedir of [patch, put, borrar]) {
        await pedir(`/auditoria/${id}`).expect(404);
        await pedir('/auditoria').expect(404);
      }
      const { auditoria } = prisma.deEmpresa(negocioId);
      const where = { id };
      const data = { autor: 'otra persona' };
      for (const operar of [
        () => auditoria.update({ where, data }),
        () => auditoria.updateMany({ where, data }),
        () => auditoria.delete({ where }),
        () => auditoria.deleteMany(),
      ] as (() => Promise<unknown>)[]) {
        await expect(operar()).rejects.toThrow('no se modifican');
      }
      expect((await ultimo()).autor).toBe('dora');
    });
  });
});
