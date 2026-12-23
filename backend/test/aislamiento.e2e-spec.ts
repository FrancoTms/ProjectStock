import {
  Body,
  Controller,
  Delete,
  Get,
  INestApplication,
  Module,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { EmpresaActual } from './../src/auth/empresa-actual.decorator.js';
import { cargarPlanes } from './../src/planes/cargar-planes.js';
import { ControlPlanService } from './../src/planes/control-plan.service.js';
import {
  type ClienteEmpresa,
  PrismaService,
} from './../src/prisma/prisma.service.js';
import { borrarEmpresas } from './borrar-empresas.js';
import { borrarUsuarios } from './borrar-usuarios.js';
import { verificarCorreo } from './verificar-correo.js';

type Datos = { nombre: string; negocioId: string };

// Todavía no hay módulos operativos: este ocupa su lugar. A propósito acepta
// cualquier dato del cliente, para probar que igual no sale de la empresa.
@Controller('prueba-aislamiento')
class PruebaController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  listar(
    @EmpresaActual() empresa: string,
    @Query() { buscar, negocioId }: { buscar?: string; negocioId?: string },
  ) {
    return this.prisma.deEmpresa(empresa).sucursal.findMany({
      where: { nombre: { contains: buscar ?? '' }, negocioId },
    });
  }

  @Get(':id')
  ver(@EmpresaActual() empresa: string, @Param('id') id: string) {
    return this.prisma
      .deEmpresa(empresa)
      .sucursal.findUniqueOrThrow({ where: { id } });
  }

  @Post()
  crear(@EmpresaActual() empresa: string, @Body() data: Datos) {
    return this.prisma.deEmpresa(empresa).sucursal.create({ data });
  }

  @Patch(':id')
  editar(
    @EmpresaActual() empresa: string,
    @Param('id') id: string,
    @Body() data: Datos,
  ) {
    return this.prisma
      .deEmpresa(empresa)
      .sucursal.update({ where: { id }, data });
  }

  @Delete(':id')
  borrar(@EmpresaActual() empresa: string, @Param('id') id: string) {
    return this.prisma.deEmpresa(empresa).sucursal.delete({ where: { id } });
  }
}

@Module({ controllers: [PruebaController] })
class PruebaModule {}

describe('Aislamiento de datos entre empresas (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@aislamiento-e2e.test';
  const SUFIJO = ' aislamiento-e2e';
  const RUTA = '/api/prueba-aislamiento';
  const NO_EXISTE = '00000000-0000-4000-8000-000000000000';
  const password = 'Segura123';

  type Empresa = {
    token: string;
    negocioId: string;
    usuarioId: string;
    sucursalId: string;
    rolId: string;
    db: ClienteEmpresa;
  };
  let a: Empresa;
  let b: Empresa;

  const servidor = () => request(app.getHttpServer());
  const como = (token: string) => {
    const pedir =
      (metodo: 'get' | 'post' | 'patch' | 'delete') => (ruta: string) =>
        servidor()[metodo](ruta).set('Authorization', `Bearer ${token}`);
    return {
      get: pedir('get'),
      post: pedir('post'),
      patch: pedir('patch'),
      delete: pedir('delete'),
    };
  };
  const ingresarNuevo = async (nombre: string): Promise<string> => {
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
    return res.body.token;
  };
  const crearEmpresa = async (nombre: string): Promise<Empresa> => {
    const token = await ingresarNuevo(nombre);
    const { body } = await como(token)
      .post('/api/empresas')
      .send({ nombre: `${nombre}${SUFIJO}`, plan: 'BASICO' })
      .expect(201);
    const negocio = await prisma.negocio.findUniqueOrThrow({
      where: { id: body.id },
      include: { usuarios: true, sucursales: true, roles: true },
    });
    return {
      token,
      negocioId: negocio.id,
      usuarioId: negocio.usuarios[0].id,
      sucursalId: negocio.sucursales[0].id,
      rolId: negocio.roles.find((rol) => rol.clave === 'DUENO')!.id,
      db: prisma.deEmpresa(negocio.id),
    };
  };
  const sucursalDeB = () =>
    prisma.sucursal.findUnique({ where: { id: b.sucursalId } });
  const limpiar = async () => {
    await borrarUsuarios(prisma, { email: { endsWith: DOMINIO } });
    await borrarEmpresas(prisma, { nombre: { endsWith: SUFIJO } });
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule, PruebaModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    prisma = app.get(PrismaService);
    await cargarPlanes(prisma);
  });

  beforeEach(async () => {
    await limpiar();
    [a, b] = await Promise.all([crearEmpresa('ana'), crearEmpresa('beto')]);
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  describe('desde la API', () => {
    it('los listados y las búsquedas solo traen datos de la empresa', async () => {
      for (const [propia, ajena] of [
        [a, b],
        [b, a],
      ]) {
        for (const filtro of ['', '?buscar=Casa']) {
          const res = await como(propia.token)
            .get(`${RUTA}${filtro}`)
            .expect(200);
          expect(res.body.map((s: { id: string }) => s.id)).toEqual([
            propia.sucursalId,
          ]);
        }
        const res = await como(propia.token)
          .get(`${RUTA}?negocioId=${ajena.negocioId}`)
          .expect(200);
        expect(res.body).toEqual([]);
      }
    });

    it('un registro ajeno responde igual que uno que no existe', async () => {
      const cliente = como(a.token);
      for (const pedir of [
        (id: string) => cliente.get(`${RUTA}/${id}`),
        (id: string) => cliente.patch(`${RUTA}/${id}`).send({ nombre: 'X' }),
        (id: string) => cliente.delete(`${RUTA}/${id}`),
      ]) {
        const ajeno = await pedir(b.sucursalId).expect(404);
        const inexistente = await pedir(NO_EXISTE).expect(404);
        expect(ajeno.body).toEqual(inexistente.body);
        expect(ajeno.body.message).toBe('No encontrado');
      }
      expect(await sucursalDeB()).toMatchObject({ nombre: 'Casa central' });
      await cliente.get(`${RUTA}/${a.sucursalId}`).expect(200);
    });

    it('ignora la empresa que mande el cliente', async () => {
      const cliente = como(a.token);
      const creada = await cliente
        .post(RUTA)
        .send({ nombre: 'Norte', negocioId: b.negocioId })
        .expect(201);
      expect(creada.body.negocioId).toBe(a.negocioId);

      const editada = await cliente
        .patch(`${RUTA}/${creada.body.id}`)
        .send({ nombre: 'Sur', negocioId: b.negocioId })
        .expect(200);
      expect(editada.body).toMatchObject({
        nombre: 'Sur',
        negocioId: a.negocioId,
      });
    });

    it('cada usuario ve su propia empresa', async () => {
      for (const { token, negocioId } of [a, b]) {
        const res = await como(token).get('/api/empresas/actual').expect(200);
        expect(res.body.empresa.id).toBe(negocioId);
      }
    });

    it('sin empresa no se accede a los módulos, pero sí a la cuenta', async () => {
      const cliente = como(await ingresarNuevo('caro'));
      const res = await cliente.get(RUTA).expect(403);
      expect(res.body.codigo).toBe('SIN_EMPRESA');
      for (const ruta of [
        'auth/me',
        'perfil',
        'planes/elegido',
        'empresas/actual',
      ]) {
        await cliente.get(`/api/${ruta}`).expect(200);
      }
      await cliente.post('/api/auth/logout').expect(204);
    });

    it('sin sesión responde 401', async () => {
      await servidor().get(RUTA).expect(401);
    });
  });

  describe('desde deEmpresa()', () => {
    it('ninguna lectura alcanza datos ajenos', async () => {
      const where = { id: b.sucursalId };
      expect(await a.db.sucursal.findUnique({ where })).toBeNull();
      expect(await a.db.sucursal.findFirst({ where })).toBeNull();
      expect(await a.db.sucursal.count({ where })).toBe(0);
      expect(
        await a.db.sucursal.findMany({
          where: { OR: [where, { negocioId: b.negocioId }] },
        }),
      ).toEqual([]);
      expect(
        await a.db.sucursal.findUnique({
          where: {
            negocioId_nombre: {
              negocioId: b.negocioId,
              nombre: 'Casa central',
            },
          },
        }),
      ).toBeNull();
      expect((await a.db.sucursal.aggregate({ _count: true }))._count).toBe(1);
      expect(await a.db.usuario.groupBy({ by: ['negocioId'] })).toEqual([
        { negocioId: a.negocioId },
      ]);
      expect(await a.db.negocio.findMany({ select: { id: true } })).toEqual([
        { id: a.negocioId },
      ]);
    });

    it('las escrituras masivas y el upsert no tocan datos ajenos', async () => {
      const where = { id: b.sucursalId };
      const nombre = 'Cambiada';
      expect(
        await a.db.sucursal.updateMany({ where, data: { nombre } }),
      ).toEqual({ count: 0 });
      expect(await a.db.sucursal.deleteMany({ where })).toEqual({ count: 0 });
      await a.db.sucursal.createMany({
        data: [{ nombre: 'Norte', negocioId: b.negocioId }],
      });
      const { id } = await a.db.sucursal.upsert({
        where,
        create: { nombre: 'Sur', negocioId: b.negocioId },
        update: { nombre },
      });
      expect(id).not.toBe(b.sucursalId);
      expect(
        await prisma.sucursal.findMany({ where: { negocioId: b.negocioId } }),
      ).toEqual([expect.objectContaining({ nombre: 'Casa central' })]);
      expect(await a.db.sucursal.count()).toBe(3);
    });

    it('no deja vincular registros de otra empresa', async () => {
      const permiso = await prisma.permiso.upsert({
        where: { codigo: 'prueba.aislamiento-e2e' },
        create: {
          codigo: 'prueba.aislamiento-e2e',
          modulo: 'prueba',
          descripcion: '-',
        },
        update: {},
      });
      try {
        const { negocioId } = a;
        const invitacion = {
          negocioId,
          email: `dani${DOMINIO}`,
          tokenHash: 'aislamiento-e2e',
          expiraEn: new Date(),
        };
        for (const vincular of [
          () =>
            a.db.usuario.update({
              where: { id: a.usuarioId },
              data: { rolId: b.rolId },
            }),
          () =>
            a.db.usuarioSucursal.create({
              data: {
                usuarioId: a.usuarioId,
                sucursalId: b.sucursalId,
                negocioId,
              },
            }),
          () =>
            a.db.rolPermiso.create({
              data: { rolId: b.rolId, permisoId: permiso.id, negocioId },
            }),
          () =>
            a.db.invitacion.create({ data: { ...invitacion, rolId: b.rolId } }),
        ]) {
          await expect(vincular()).rejects.toMatchObject({
            status: 404,
            message: 'No encontrado',
          });
        }
        await a.db.rolPermiso.create({
          data: { rolId: a.rolId, permisoId: permiso.id, negocioId },
        });
      } finally {
        await prisma.permiso.delete({ where: { id: permiso.id } });
      }
    });

    it('rechaza lo que no puede limitar a la empresa', async () => {
      for (const consulta of [
        // Escritura anidada: podría traerse un usuario ajeno.
        () =>
          a.db.rol.update({
            where: { id: a.rolId },
            data: { usuarios: { connect: { id: b.usuarioId } } },
          }),
        // Un catálogo compartido, con los datos de quienes lo usan.
        () => a.db.plan.findMany({ include: { suscripciones: true } }),
        () => a.db.plan.updateMany({ data: { activo: false } }),
        // Modelos sin negocioId.
        () => a.db.sesion.findMany(),
        () => a.db.adminPlataforma.findMany(),
        () => a.db.negocio.create({ data: { nombre: `Otra${SUFIJO}` } }),
        () => a.db.$queryRaw`SELECT id FROM sucursales`,
        () => a.db.$queryRawUnsafe('SELECT id FROM sucursales'),
      ] as (() => Promise<unknown>)[]) {
        await expect(consulta()).rejects.toThrow(
          /no anidado|relaciones|no se puede usar|SQL directo/,
        );
      }
      expect(() => prisma.deEmpresa('')).toThrow('negocioId');
    });

    it('permite los catálogos y el SQL que filtra por la empresa', async () => {
      expect(await a.db.plan.count()).toBeGreaterThanOrEqual(3);
      expect(
        await a.db
          .$queryRaw`SELECT id FROM sucursales WHERE negocio_id = ${a.negocioId}`,
      ).toEqual([{ id: a.sucursalId }]);
    });

    it('también aísla dentro de una transacción y de conCupo()', async () => {
      const where = { id: b.sucursalId };
      await expect(
        a.db.$transaction(async (tx) => {
          await tx.sucursal.create({
            data: { nombre: 'Norte', negocioId: a.negocioId },
          });
          await tx.sucursal.delete({ where });
        }),
      ).rejects.toMatchObject({ status: 404 });
      // Se deshizo también la que era propia.
      expect(await a.db.sucursal.count()).toBe(1);

      expect(
        await app
          .get(ControlPlanService, { strict: false })
          .conCupo(a.negocioId, [], (tx) => tx.sucursal.findUnique({ where })),
      ).toBeNull();
      expect(await sucursalDeB()).not.toBeNull();
    });
  });
});
