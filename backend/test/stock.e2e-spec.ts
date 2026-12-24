import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import type { ClaveRol } from './../src/permisos/catalogo.js';
import { cargarPlanes } from './../src/planes/cargar-planes.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { borrarEmpresas } from './borrar-empresas.js';
import { borrarUsuarios } from './borrar-usuarios.js';
import { verificarCorreo } from './verificar-correo.js';

type Cantidades = { cantidad: string; minimo: string | null; nivel: string };
type Inventario = {
  productos: (Cantidades & {
    id: string;
    nombre: string;
    variante: string | null;
    categoria: { nombre: string } | null;
    sucursales: (Cantidades & { id: string; nombre: string })[];
  })[];
  total: number;
  pagina: number;
  paginas: number;
  hayProductos: boolean;
};

describe('Consulta de stock (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@stock-e2e.test';
  const SUFIJO = ' stock-e2e';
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
      .get('/api/stock')
      .query(filtros)
      .set('Authorization', `Bearer ${token}`);
  const consultar = async (filtros: object = {}, token = dueno) =>
    (await pedir(filtros, token).expect(200)).body as Inventario;
  const nombres = async (filtros: object = {}, token = dueno) =>
    (await consultar(filtros, token)).productos.map((p) =>
      p.variante ? `${p.nombre} (${p.variante})` : p.nombre,
    );
  // Todavía no se cargan desde el sistema (HU-02-24 y HU-02-35): se escribe directo.
  const poner = (
    productoId: string,
    cantidad: number,
    minimo: number | null = null,
    sucursalId = central,
  ) =>
    prisma.stock.update({
      where: { productoId_sucursalId: { productoId, sucursalId } },
      data: { cantidad, minimo },
    });
  const elegirSucursal = (sucursalId: string | null, token = dueno) =>
    servidor()
      .put('/api/sucursales/activa')
      .set('Authorization', `Bearer ${token}`)
      .send({ sucursalId });
  const crearSucursal = async (nombre: string) => {
    const res = await servidor()
      .post('/api/sucursales')
      .set('Authorization', `Bearer ${dueno}`)
      .send({ nombre })
      .expect(201);
    return res.body.id as string;
  };
  const crearCategoria = async (nombre: string, categoriaPadreId?: string) => {
    const res = await servidor()
      .post('/api/categorias')
      .set('Authorization', `Bearer ${dueno}`)
      .send({ nombre, categoriaPadreId })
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

  it('muestra el stock, el mínimo y el estado de cada producto', async () => {
    const yerba = await crear('Yerba', { precioCosto: 987 });
    await crear('Azúcar', { unidadMedida: 'KG' });
    await poner(yerba.id, 12, 20);
    const inventario = await consultar();
    expect(inventario).toMatchObject({
      total: 2,
      pagina: 1,
      paginas: 1,
      hayProductos: true,
    });
    expect(inventario.productos).toEqual([
      expect.objectContaining({
        nombre: 'Azúcar',
        cantidad: '0',
        minimo: null,
        nivel: 'sin',
      }),
      {
        id: yerba.id,
        nombre: 'Yerba',
        variante: null,
        sku: 'P-00001',
        unidadMedida: 'UNIDAD',
        categoria: null,
        cantidad: '12',
        minimo: '20',
        nivel: 'bajo',
        sucursales: [],
      },
    ]);
    expect(JSON.stringify(inventario)).not.toContain('987');
  });

  it.each([
    [-1, 10, 'sin'],
    [0, 10, 'sin'],
    [0, null, 'sin'],
    [0.001, 10, 'critico'],
    [5, 10, 'critico'],
    [5.001, 10, 'bajo'],
    [10, 10, 'bajo'],
    [10.001, 10, 'normal'],
    [0.001, null, 'normal'],
    [0.001, 0, 'normal'],
  ])('%d con mínimo %s: %s', async (cantidad, minimo, nivel) => {
    const { id } = await crear('Queso', { unidadMedida: 'KG' });
    await poner(id, cantidad, minimo);
    expect((await consultar()).productos[0].nivel).toBe(nivel);
    expect(await nombres({ estado: nivel })).toEqual(['Queso']);
    for (const otro of ['sin', 'critico', 'bajo', 'normal']) {
      if (otro !== nivel) expect(await nombres({ estado: otro })).toEqual([]);
    }
  });

  it('cada variante va por separado, en su orden, y sin el producto que las agrupa', async () => {
    const ropa = await crearCategoria('Ropa');
    const remera = await crear('Remera', {
      sku: 'MODELO-9',
      categoriaId: ropa,
      variantes: {
        atributos: ['Talle', 'Color'],
        combinaciones: [
          { valores: ['M', 'Rojo'], sku: 'ROJA', codigoBarras: '7790002' },
          { valores: ['L', 'Azul'], sku: 'AZUL' },
        ],
      },
    });
    await poner(remera.variantes[0].id, 3, 10);
    await poner(remera.variantes[1].id, 4);
    const { productos, total } = await consultar();
    expect(total).toBe(2);
    expect(productos).toMatchObject([
      { variante: 'M / Rojo', cantidad: '3', nivel: 'critico' },
      { variante: 'L / Azul', cantidad: '4', nivel: 'normal' },
    ]);
    // La categoría es la del producto que las agrupa.
    expect(productos.map((p) => p.categoria?.nombre)).toEqual(['Ropa', 'Ropa']);

    const todas = ['Remera (M / Rojo)', 'Remera (L / Azul)'];
    expect(await nombres({ categoria: ropa })).toEqual(todas);
    expect(await nombres({ buscar: 'modelo-9' })).toEqual(todas);
    expect(await nombres({ buscar: 'remera azul' })).toEqual([todas[1]]);
    expect(await nombres({ buscar: '7790002' })).toEqual([todas[0]]);
    expect(await nombres({ buscar: 'rojo azul' })).toEqual([]);
  });

  it('filtra por categoría, con sus subcategorías, junto con texto y estado', async () => {
    const almacen = await crearCategoria('Almacén');
    const infusiones = await crearCategoria('Infusiones', almacen);
    const yerba = await crear('Yerba', { categoriaId: infusiones });
    await crear('Té', { categoriaId: infusiones });
    await crear('Fideos', { categoriaId: almacen });
    await crear('Yerbera');
    await poner(yerba.id, 1);
    expect(await nombres({ categoria: almacen })).toEqual([
      'Fideos',
      'Té',
      'Yerba',
    ]);
    expect(await nombres({ categoria: infusiones, estado: 'sin' })).toEqual([
      'Té',
    ]);
    expect(await nombres({ categoria: almacen, buscar: 'yerb' })).toEqual([
      'Yerba',
    ]);
    expect(await nombres({ buscar: '%' })).toEqual([]);
  });

  it('no incluye los productos inactivos', async () => {
    const viejo = await crear('Viejo');
    await prisma.producto.update({
      where: { id: viejo.id },
      data: { activo: false },
    });
    expect(await consultar()).toMatchObject({ total: 0, hayProductos: false });
    await crear('Yerba');
    expect(await nombres()).toEqual(['Yerba']);
    expect(await consultar({ buscar: 'viejo' })).toMatchObject({
      total: 0,
      hayProductos: true,
    });
  });

  it('pagina de a 20, sin repetir ni saltear, y no pasa de la última', async () => {
    await prisma.producto.createMany({
      data: Array.from({ length: 45 }, (_, i) => ({
        id: `stock-e2e-${i}`,
        negocioId,
        sku: `S-${i}`,
        nombre: `Producto ${i % 2}`,
        unidadMedida: 'UNIDAD' as const,
        precioVenta: 10,
      })),
    });
    await prisma.stock.createMany({
      data: Array.from({ length: 45 }, (_, i) => ({
        productoId: `stock-e2e-${i}`,
        sucursalId: central,
        negocioId,
      })),
    });
    const paginas = await Promise.all(
      [1, 2, 3].map((pagina) => consultar({ pagina })),
    );
    expect(paginas.map((p) => p.productos.length)).toEqual([20, 20, 5]);
    const ids = paginas.flatMap((p) => p.productos.map((x) => x.id));
    expect(new Set(ids).size).toBe(45);
    expect(await consultar({ pagina: 9 })).toMatchObject({ pagina: 3 });
  });

  describe('con varias sucursales', () => {
    let norte: string;
    let yerba: string;

    beforeEach(async () => {
      ({ id: yerba } = await crear('Yerba'));
      norte = await crearSucursal('Norte');
      await poner(yerba, 30, 10);
      await poner(yerba, 2, 5, norte);
    });

    it('con "todas" muestra el total y el detalle de cada una', async () => {
      await elegirSucursal(null).expect(200);
      const { productos } = await consultar();
      expect(productos).toMatchObject([
        {
          cantidad: '32',
          minimo: '15',
          nivel: 'normal',
          sucursales: [
            { id: central, cantidad: '30', minimo: '10', nivel: 'normal' },
            { nombre: 'Norte', cantidad: '2', minimo: '5', nivel: 'critico' },
          ],
        },
      ]);
    });

    it('con "todas", el estado encuentra también lo que falta en una sola', async () => {
      await elegirSucursal(null).expect(200);
      expect(await nombres({ estado: 'critico' })).toEqual(['Yerba']);
      expect(await nombres({ estado: 'normal' })).toEqual(['Yerba']);
      expect(await nombres({ estado: 'sin' })).toEqual([]);
      // Entre las dos queda bajo, aunque ninguna lo esté.
      await poner(yerba, 0, 10);
      await poner(yerba, 9, 5, norte);
      expect((await consultar()).productos[0].nivel).toBe('bajo');
      expect(await nombres({ estado: 'bajo' })).toEqual(['Yerba']);
    });

    it('con una elegida, solo la de esa', async () => {
      await elegirSucursal(norte).expect(200);
      expect((await consultar()).productos).toMatchObject([
        { cantidad: '2', minimo: '5', nivel: 'critico', sucursales: [] },
      ]);
      expect(await nombres({ estado: 'normal' })).toEqual([]);
    });

    it('el encargado ve solo las que tiene asignadas', async () => {
      const encargado = await conRol('ENCARGADO', [norte]);
      expect((await consultar({}, encargado)).productos).toMatchObject([
        { cantidad: '2', sucursales: [] },
      ]);
      await elegirSucursal(central, encargado).expect(403);
      await elegirSucursal(null, encargado).expect(400);
      expect((await consultar({}, encargado)).productos[0].cantidad).toBe('2');
    });

    it('sin sucursales asignadas no ve nada', async () => {
      const encargado = await conRol('ENCARGADO');
      expect(await consultar({}, encargado)).toMatchObject({
        productos: [],
        total: 0,
        hayProductos: true,
      });
    });

    it('una sucursal desactivada no suma', async () => {
      await elegirSucursal(null).expect(200);
      await prisma.sucursal.update({
        where: { id: norte },
        data: { activa: false },
      });
      expect((await consultar()).productos).toMatchObject([
        { cantidad: '30', sucursales: [] },
      ]);
    });
  });

  it('sin permiso para ver el stock, se rechaza', async () => {
    const empleado = await conRol('EMPLEADO', [central]);
    await pedir({}, empleado).expect(200);
    await prisma.rolPermiso.deleteMany({
      where: {
        negocioId,
        rol: { clave: 'EMPLEADO' },
        permiso: { codigo: 'stock.ver' },
      },
    });
    const res = await pedir({}, empleado).expect(403);
    expect(res.body.permiso).toBe('stock.ver');
  });

  it('no muestra el stock de otra empresa', async () => {
    const categoria = await crearCategoria('Almacén');
    const { id } = await crear('Yerba', { categoriaId: categoria });
    await poner(id, 5);
    const otro = await registrar('otro');
    await crearEmpresa(otro, 'Kiosco');
    for (const filtros of [{}, { buscar: 'yerba' }, { categoria }]) {
      expect(await consultar(filtros, otro)).toMatchObject({
        total: 0,
        hayProductos: false,
      });
    }
  });

  it.each([
    [{ estado: 'medio' }, 'El estado no es válido'],
    [{ categoria: 'x' }, 'La categoría no es válida'],
    [{ pagina: 0 }, 'La página no es válida'],
    [{ buscar: 'x'.repeat(101) }, 'no puede superar los 100 caracteres'],
  ])('rechaza %j', async (filtros, mensaje) => {
    const res = await pedir(filtros).expect(400);
    expect(res.body.message.join()).toContain(mensaje);
  });
});
