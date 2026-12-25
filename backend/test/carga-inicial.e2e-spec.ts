import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import type { ClaveRol } from './../src/permisos/catalogo.js';
import { cargarPlanes } from './../src/planes/cargar-planes.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { registrarMovimientos } from './../src/stock/registrar-movimientos.js';
import { borrarEmpresas } from './borrar-empresas.js';
import { borrarUsuarios } from './borrar-usuarios.js';
import { verificarCorreo } from './verificar-correo.js';

type Lista = {
  productos: {
    id: string;
    nombre: string;
    variante: string | null;
    cantidad: string;
    conMovimientos: boolean;
  }[];
  total: number;
  hayProductos: boolean;
};

describe('Carga de stock inicial (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@carga-inicial-e2e.test';
  const SUFIJO = ' carga-inicial-e2e';
  const password = 'Segura123';

  let dueno: string;
  let negocioId: string;
  let central: string;

  const servidor = () => request(app.getHttpServer());
  const crear = async (nombre: string, datos: object = {}) => {
    const res = await servidor()
      .post('/api/productos')
      .set('Authorization', `Bearer ${dueno}`)
      .send({ nombre, unidadMedida: 'UNIDAD', precioVenta: 100, ...datos })
      .expect(201);
    return res.body as { id: string; variantes: { id: string }[] };
  };
  const pedir = (filtros: object = {}, token = dueno) =>
    servidor()
      .get('/api/stock/carga-inicial')
      .query({ sucursalId: central, ...filtros })
      .set('Authorization', `Bearer ${token}`);
  const listar = async (filtros: object = {}, token = dueno) =>
    (await pedir(filtros, token).expect(200)).body as Lista;
  // [[producto, cantidad]…]
  const cargar = (
    productos: [string, unknown][],
    sucursalId = central,
    token = dueno,
  ) =>
    servidor()
      .post('/api/stock/carga-inicial')
      .set('Authorization', `Bearer ${token}`)
      .send({
        sucursalId,
        productos: productos.map(([productoId, cantidad]) => ({
          productoId,
          cantidad,
        })),
      });
  const stockDe = async (productoId: string, sucursalId = central) => {
    const { cantidad } = await prisma.stock.findUniqueOrThrow({
      where: { productoId_sucursalId: { productoId, sucursalId } },
    });
    return Number(cantidad);
  };
  const movimientos = async () =>
    (
      await prisma.movimientoStock.findMany({
        where: { negocioId },
        orderBy: [{ creadoEn: 'asc' }, { stockResultante: 'asc' }],
      })
    ).map((m) => ({
      ...m,
      cantidad: Number(m.cantidad),
      stockResultante: Number(m.stockResultante),
    }));
  const crearSucursal = async (nombre: string) => {
    const res = await servidor()
      .post('/api/sucursales')
      .set('Authorization', `Bearer ${dueno}`)
      .send({ nombre })
      .expect(201);
    return res.body.id as string;
  };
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
  const conRol = async (clave: ClaveRol, sucursalIds: string[] = []) => {
    const token = await registrar(clave.toLowerCase());
    const rol = await prisma.rol.findFirstOrThrow({
      where: { negocioId, clave },
    });
    const { id: usuarioId } = await prisma.usuario.update({
      where: { email: `${clave.toLowerCase()}${DOMINIO}` },
      data: { negocioId, rolId: rol.id },
    });
    await prisma.usuarioSucursal.createMany({
      data: sucursalIds.map((sucursalId) => ({
        usuarioId,
        sucursalId,
        negocioId,
      })),
    });
    return token;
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
    negocioId = await crearEmpresa(dueno, 'Almacén');
    await prisma.suscripcion.update({
      where: { negocioId },
      data: { plan: { connect: { codigo: 'COMPLETO' } } },
    });
    ({ id: central } = await prisma.sucursal.findFirstOrThrow({
      where: { negocioId },
    }));
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  it('genera un movimiento por producto y el stock queda en esa cantidad', async () => {
    const yerba = await crear('Yerba');
    const queso = await crear('Queso', { unidadMedida: 'KG' });
    const te = await crear('Té');
    await cargar([
      [yerba.id, 12],
      [queso.id, 1.255],
    ]).expect(204);
    expect(await stockDe(yerba.id)).toBe(12);
    expect(await stockDe(queso.id)).toBe(1.255);
    expect(await stockDe(te.id)).toBe(0);

    const { id: usuarioId } = await prisma.usuario.findUniqueOrThrow({
      where: { email: `dueno${DOMINIO}` },
    });
    const comun = {
      tipo: 'CARGA_INICIAL',
      sucursalId: central,
      usuarioId,
      autor: 'dueno',
    };
    expect(await movimientos()).toEqual([
      expect.objectContaining({
        ...comun,
        productoId: queso.id,
        cantidad: 1.255,
        stockResultante: 1.255,
      }),
      expect.objectContaining({
        ...comun,
        productoId: yerba.id,
        cantidad: 12,
        stockResultante: 12,
      }),
    ]);
  });

  it('con movimientos en esa sucursal, indica usar un ajuste y no carga ninguno', async () => {
    const yerba = await crear('Yerba');
    const te = await crear('Té');
    await cargar([[yerba.id, 12]]).expect(204);
    const res = await cargar([
      [te.id, 3],
      [yerba.id, 20],
    ]).expect(409);
    expect(res.body).toMatchObject({
      codigo: 'CON_MOVIMIENTOS',
      productoIds: [yerba.id],
      message: expect.stringMatching(
        /^Yerba ya tiene movimientos en .*ajuste$/,
      ),
    });
    expect(await stockDe(yerba.id)).toBe(12);
    expect(await stockDe(te.id)).toBe(0);
    expect(await movimientos()).toHaveLength(1);
  });

  it('cada sucursal tiene su carga inicial', async () => {
    const yerba = await crear('Yerba');
    const norte = await crearSucursal('Norte');
    await cargar([[yerba.id, 12]]).expect(204);
    expect((await listar({ sucursalId: norte })).productos).toMatchObject([
      { cantidad: '0', conMovimientos: false },
    ]);
    await cargar([[yerba.id, 5]], norte).expect(204);
    expect(await stockDe(yerba.id)).toBe(12);
    expect(await stockDe(yerba.id, norte)).toBe(5);
  });

  it('si dos personas cargan el mismo a la vez, vale una sola', async () => {
    const { id } = await crear('Yerba');
    const respuestas = await Promise.all(
      [1, 2, 3, 4].map((cantidad) => cargar([[id, cantidad]])),
    );
    const estados = respuestas.map((r) => r.status);
    expect(estados.filter((estado) => estado === 204)).toHaveLength(1);
    expect(estados.filter((estado) => estado === 409)).toHaveLength(3);
    const [unico, ...resto] = await movimientos();
    expect(resto).toEqual([]);
    expect(await stockDe(id)).toBe(unico.cantidad);
  });

  it('las variantes se cargan por separado, y no el producto que las agrupa', async () => {
    const remera = await crear('Remera', {
      variantes: {
        atributos: ['Talle'],
        combinaciones: [{ valores: ['M'] }, { valores: ['L'] }],
      },
    });
    const [m, l] = remera.variantes;
    await cargar([
      [m.id, 3],
      [l.id, 4],
    ]).expect(204);
    expect([await stockDe(m.id), await stockDe(l.id)]).toEqual([3, 4]);
    await cargar([[remera.id, 1]]).expect(404);
  });

  it('respeta la unidad de medida de cada producto', async () => {
    const yerba = await crear('Yerba');
    const res = await cargar([[yerba.id, 1.5]]).expect(400);
    expect(res.body.message).toMatch(/^Yerba: .*entera$/);
    expect(await movimientos()).toEqual([]);
  });

  it('lista primero los que faltan, con filtros y sin los inactivos', async () => {
    const azucar = await crear('Azúcar');
    await crear('Té');
    await crear('Yerba');
    const viejo = await crear('Viejo');
    await prisma.producto.update({
      where: { id: viejo.id },
      data: { activo: false },
    });
    await cargar([[azucar.id, 7]]).expect(204);
    const lista = await listar();
    expect(lista).toMatchObject({ total: 3, hayProductos: true });
    expect(
      lista.productos.map((p) => [p.nombre, p.cantidad, p.conMovimientos]),
    ).toEqual([
      ['Té', '0', false],
      ['Yerba', '0', false],
      ['Azúcar', '7', true],
    ]);
    expect((await listar({ buscar: 'yer' })).productos).toMatchObject([
      { nombre: 'Yerba' },
    ]);
    await cargar([[viejo.id, 1]]).expect(404);
  });

  it('solo en las sucursales donde trabaja y con permiso', async () => {
    const { id } = await crear('Yerba');
    const norte = await crearSucursal('Norte');
    const encargado = await conRol('ENCARGADO', [norte]);
    await cargar([[id, 2]], norte, encargado).expect(204);
    await pedir({ sucursalId: norte }, encargado).expect(200);
    await pedir({}, encargado).expect(403);
    const res = await cargar([[id, 2]], central, encargado).expect(403);
    expect(res.body.codigo).toBe('SIN_ACCESO_SUCURSAL');
    const empleado = await conRol('EMPLEADO', [central]);
    await pedir({}, empleado).expect(403);
    const sinPermiso = await cargar([[id, 2]], central, empleado).expect(403);
    expect(sinPermiso.body.permiso).toBe('stock.ajustar');
    expect(await stockDe(id)).toBe(0);
  });

  it('no en una sucursal que quedó fuera del plan', async () => {
    const { id } = await crear('Yerba');
    const norte = await crearSucursal('Norte');
    await prisma.sucursal.update({
      where: { id: norte },
      data: { soloConsulta: true },
    });
    const res = await cargar([[id, 2]], norte).expect(403);
    expect(res.body.codigo).toBe('SUCURSAL_SOLO_CONSULTA');
  });

  it('no toca los productos de otra empresa', async () => {
    const { id } = await crear('Yerba');
    const otro = await registrar('otro');
    const ajeno = await crearEmpresa(otro, 'Kiosco');
    const { id: suya } = await prisma.sucursal.findFirstOrThrow({
      where: { negocioId: ajeno },
    });
    expect(await listar({ sucursalId: suya }, otro)).toMatchObject({
      total: 0,
      hayProductos: false,
    });
    await cargar([[id, 2]], suya, otro).expect(404);
    await cargar([[id, 2]], central, otro).expect(403);
    expect(await stockDe(id)).toBe(0);
  });

  it('queda en el registro de actividad', async () => {
    const yerba = await crear('Yerba');
    const te = await crear('Té');
    const queso = await crear('Queso', { unidadMedida: 'KG' });
    const { nombre: sucursal } = await prisma.sucursal.findUniqueOrThrow({
      where: { id: central },
    });
    await cargar([[yerba.id, 12]]).expect(204);
    await cargar([
      [te.id, 3],
      [queso.id, 1.5],
    ]).expect(204);
    const [uno, varios] = await prisma.auditoria.findMany({
      where: { negocioId, accion: 'stock.cargar_inicial' },
      orderBy: { creadoEn: 'asc' },
    });
    expect(uno).toMatchObject({
      entidad: 'Yerba',
      entidadId: yerba.id,
      cambios: [
        { campo: 'sucursales', despues: [sucursal] },
        { campo: 'stock', antes: null, despues: 12 },
      ],
    });
    expect(varios).toMatchObject({
      entidad: '2 productos',
      cambios: [
        { campo: 'sucursales', despues: [sucursal] },
        { campo: 'productos', despues: ['Queso: 1,5', 'Té: 3'] },
      ],
    });
  });

  it.each([
    [[], 'Ingresá la cantidad de al menos un producto'],
    [[['x', 1]], 'no son válidos'],
    [[['ID', 0]], 'mayor que 0'],
    [[['ID', -1]], 'mayor que 0'],
    [[['ID', '5']], 'mayor que 0'],
    [[['ID', 1.2345]], 'hasta 3 decimales'],
    [[['ID', 1e9]], 'demasiado alta'],
    [
      [
        ['ID', 1],
        ['ID', 2],
      ],
      'repetido',
    ],
  ] as [[string, unknown][], string][])(
    'rechaza %j',
    async (pedidos, mensaje) => {
      const { id } = await crear('Yerba');
      const res = await cargar(
        pedidos.map(([p, cantidad]) => [p === 'ID' ? id : p, cantidad]),
      ).expect(400);
      expect([res.body.message].flat().join()).toContain(mensaje);
    },
  );

  describe('registrarMovimientos', () => {
    const mover = (lineas: [string, number][]) =>
      prisma.deEmpresa(negocioId).$transaction((tx) =>
        registrarMovimientos(tx, negocioId, {
          tipo: 'CARGA_INICIAL',
          sucursalId: central,
          usuarioId: null,
          movimientos: lineas.map(([productoId, cantidad]) => ({
            productoId,
            cantidad,
          })),
        }),
      );

    it('suma y resta sobre lo que había, sin errores de redondeo', async () => {
      const { id } = await crear('Queso', { unidadMedida: 'KG' });
      await mover([[id, 0.1]]);
      await mover([
        [id, 0.2],
        [id, -0.05],
      ]);
      expect(await stockDe(id)).toBe(0.25);
      expect((await movimientos()).map((m) => m.stockResultante)).toEqual([
        0.1, 0.25, 0.3,
      ]);
    });

    it('a la vez, ninguno se pierde', async () => {
      const yerba = await crear('Yerba');
      const te = await crear('Té');
      await Promise.all(
        Array.from({ length: 8 }, (_, i) =>
          mover(
            i % 2
              ? [
                  [yerba.id, 1],
                  [te.id, 2],
                ]
              : [
                  [te.id, 2],
                  [yerba.id, 1],
                ],
          ),
        ),
      );
      expect([await stockDe(yerba.id), await stockDe(te.id)]).toEqual([8, 16]);
    });

    it('no se editan ni se borran', async () => {
      const { id } = await crear('Yerba');
      await mover([[id, 1]]);
      const db = prisma.deEmpresa(negocioId);
      for (const operar of [
        () => db.movimientoStock.updateMany({ data: { cantidad: 2 } }),
        () => db.movimientoStock.deleteMany(),
      ]) {
        await expect(operar()).rejects.toThrow('no se modifican');
      }
    });
  });
});
