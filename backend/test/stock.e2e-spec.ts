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

type Cantidades = {
  cantidad: string;
  minimo: string | null;
  maximo: string | null;
  reponer: string | null;
  nivel: string;
  ubicacion: string | null;
};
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
  // Sin movimientos, para probar solo la consulta: se escribe directo.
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
    const yerba = await crear('Yerba', {
      precioVenta: 2000,
      precioCosto: 987,
    });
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
        reservado: '0',
        disponible: '12',
        minimo: '20',
        maximo: null,
        reponer: null,
        nivel: 'bajo',
        ubicacion: null,
        porLlegar: null,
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
          { valores: ['M', 'Rojo'], sku: 'ROJA', codigosBarras: ['7790002'] },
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

  describe('stock mínimo y máximo', () => {
    let yerba: string;

    beforeEach(async () => {
      ({ id: yerba } = await crear('Yerba'));
    });

    const definir = (datos: object, token = dueno) =>
      servidor()
        .put('/api/stock/limites')
        .set('Authorization', `Bearer ${token}`)
        .send({ productoIds: [yerba], sucursalIds: [central], ...datos });
    const limites = async (productoId = yerba, sucursalId = central) => {
      const fila = await prisma.stock.findUniqueOrThrow({
        where: { productoId_sucursalId: { productoId, sucursalId } },
      });
      return [fila.minimo, fila.maximo].map((v) => v && Number(v));
    };
    const registros = () =>
      prisma.auditoria.findMany({
        where: { negocioId, accion: 'stock.definir_limites' },
        orderBy: { creadoEn: 'asc' },
      });

    it('definen el estado y cuánto reponer', async () => {
      await poner(yerba, 4);
      await definir({ minimo: 10, maximo: 25 }).expect(204);
      const ver = async () => (await consultar()).productos[0];
      expect(await ver()).toMatchObject({
        cantidad: '4',
        minimo: '10',
        maximo: '25',
        reponer: '21',
        nivel: 'critico',
      });
      // Por encima del mínimo todavía no hace falta reponer.
      await definir({ minimo: 3 }).expect(204);
      expect(await ver()).toMatchObject({ nivel: 'normal', reponer: null });
      // Sin mínimo no hay bajo ni crítico.
      await definir({ minimo: null }).expect(204);
      expect(await ver()).toMatchObject({
        minimo: null,
        maximo: '25',
        nivel: 'normal',
      });
    });

    it('lo que no viene queda como está; null lo quita', async () => {
      await definir({ minimo: 10, maximo: 25 }).expect(204);
      await definir({ maximo: 30 }).expect(204);
      expect(await limites()).toEqual([10, 30]);
      await definir({ minimo: null, maximo: null }).expect(204);
      expect(await limites()).toEqual([null, null]);
      await definir({ minimo: 0, maximo: 0 }).expect(204);
      expect(await limites()).toEqual([0, 0]);
    });

    it('el máximo no puede ser menor que el mínimo, tampoco contra el guardado', async () => {
      const juntos = await definir({ minimo: 10, maximo: 9 }).expect(400);
      expect(juntos.body.message).toBe(
        'El máximo no puede ser menor que el mínimo',
      );
      await definir({ minimo: 10, maximo: 20 }).expect(204);
      const solo = await definir({ maximo: 5 }).expect(400);
      expect(solo.body.message).toContain('Yerba');
      await definir({ minimo: 21 }).expect(400);
      expect(await limites()).toEqual([10, 20]);
    });

    it('se aplican a varios productos y sucursales: todos o ninguno', async () => {
      const norte = await crearSucursal('Norte');
      const remera = await crear('Remera', {
        variantes: {
          atributos: ['Talle'],
          combinaciones: [{ valores: ['M'] }, { valores: ['L'] }],
        },
      });
      const [m, l] = remera.variantes.map((v) => v.id);
      const varios = {
        productoIds: [yerba, m],
        sucursalIds: [central, norte],
      };
      await definir({ ...varios, minimo: 2, maximo: 8 }).expect(204);
      for (const producto of varios.productoIds) {
        for (const sucursal of varios.sucursalIds) {
          expect(await limites(producto, sucursal)).toEqual([2, 8]);
        }
      }
      expect(await limites(l)).toEqual([null, null]);

      // En una sola el mínimo queda por encima: no cambia ninguna.
      await definir({ minimo: 6, sucursalIds: [norte] }).expect(204);
      await definir({ ...varios, maximo: 5 }).expect(400);
      expect(await limites(m)).toEqual([2, 8]);

      // El que agrupa las variantes no tiene stock.
      await definir({ productoIds: [yerba, remera.id], minimo: 1 }).expect(404);
      expect(await limites()).toEqual([2, 8]);
    });

    it('con "todas", suma lo que falta y el máximo solo si lo tienen todas', async () => {
      const norte = await crearSucursal('Norte');
      await elegirSucursal(null).expect(200);
      await definir({ minimo: 5, maximo: 10 }).expect(204);
      const ver = async () => (await consultar()).productos[0];
      expect(await ver()).toMatchObject({
        maximo: null,
        reponer: '10',
        sucursales: [
          { maximo: '10', reponer: '10' },
          { maximo: null, reponer: null },
        ],
      });
      await definir({ sucursalIds: [norte], maximo: 7 }).expect(204);
      expect(await ver()).toMatchObject({ maximo: '17', reponer: '17' });
    });

    it('respeta la unidad de medida de cada producto', async () => {
      const { id: queso } = await crear('Queso', { unidadMedida: 'KG' });
      await definir({ productoIds: [queso], minimo: 1.255 }).expect(204);
      expect(await limites(queso)).toEqual([1.255, null]);
      const res = await definir({
        productoIds: [queso, yerba],
        minimo: 1.5,
      }).expect(400);
      expect(res.body.message).toContain('Yerba: Este producto se maneja por');
      expect(await limites(queso)).toEqual([1.255, null]);
    });

    it('solo en las sucursales donde trabaja y con permiso', async () => {
      const norte = await crearSucursal('Norte');
      const encargado = await conRol('ENCARGADO', [norte]);
      await definir({ minimo: 1, sucursalIds: [norte] }, encargado).expect(204);
      const res = await definir(
        { minimo: 1, sucursalIds: [norte, central] },
        encargado,
      ).expect(403);
      expect(res.body.codigo).toBe('SIN_ACCESO_SUCURSAL');
      const empleado = await conRol('EMPLEADO', [central]);
      const sinPermiso = await definir({ minimo: 1 }, empleado).expect(403);
      expect(sinPermiso.body.permiso).toBe('stock.ajustar');
      expect(await limites()).toEqual([null, null]);
    });

    it('no en una sucursal que quedó fuera del plan', async () => {
      const norte = await crearSucursal('Norte');
      await prisma.sucursal.update({
        where: { id: norte },
        data: { soloConsulta: true },
      });
      const res = await definir({
        minimo: 1,
        sucursalIds: [central, norte],
      }).expect(403);
      expect(res.body.codigo).toBe('SUCURSAL_SOLO_CONSULTA');
      expect(await limites()).toEqual([null, null]);
    });

    it('no toca los productos de otra empresa', async () => {
      const otro = await registrar('otro');
      const ajeno = await crearEmpresa(otro, 'Kiosco');
      const { id: suya } = await prisma.sucursal.findFirstOrThrow({
        where: { negocioId: ajeno },
      });
      await definir({ minimo: 1, sucursalIds: [suya] }, otro).expect(404);
      await definir({ minimo: 1 }, otro).expect(403);
      expect(await limites()).toEqual([null, null]);
    });

    it('queda en el registro de actividad, solo si cambió algo', async () => {
      const { id: te } = await crear('Té');
      await definir({ minimo: 10 }).expect(204);
      await definir({ minimo: 10 }).expect(204);
      await definir({ productoIds: [yerba, te], minimo: 4 }).expect(204);
      const [uno, varios, ...resto] = await registros();
      expect(resto).toEqual([]);
      expect(uno).toMatchObject({
        entidad: 'Yerba',
        entidadId: yerba,
        cambios: [
          { campo: 'sucursales', antes: null },
          { campo: 'stockMinimo', antes: null, despues: 10 },
        ],
      });
      expect(varios).toMatchObject({
        entidad: '2 productos',
        cambios: [
          { campo: 'sucursales' },
          { campo: 'stockMinimo', antes: 'Distintos valores', despues: 4 },
          { campo: 'productos', despues: ['Té', 'Yerba'] },
        ],
      });
    });

    it.each([
      [{}, 'Ingresá el mínimo, el máximo o los dos'],
      [{ minimo: -1 }, 'El mínimo tiene que ser un número desde 0'],
      [{ maximo: 1.2345 }, 'El máximo tiene que ser un número desde 0'],
      [{ maximo: 1e9 }, 'El máximo es demasiado alto'],
      [{ minimo: 1, productoIds: [] }, 'Elegí al menos un producto'],
      [{ minimo: 1, sucursalIds: [] }, 'Elegí al menos una sucursal'],
      [{ minimo: 1, productoIds: ['x'] }, 'no son válidos'],
    ])('rechaza %j', async (datos, mensaje) => {
      const res = await definir(datos).expect(400);
      expect([res.body.message].flat().join()).toContain(mensaje);
    });
  });

  describe('stock crítico', () => {
    const pedirCritico = (filtros: object = {}, token = dueno) =>
      servidor()
        .get('/api/stock/critico')
        .query(filtros)
        .set('Authorization', `Bearer ${token}`);
    const critico = async (filtros: object = {}, token = dueno) =>
      (await pedirCritico(filtros, token).expect(200)).body as Inventario;
    const faltan = async (filtros: object = {}, token = dueno) =>
      (await critico(filtros, token)).productos.map((p) => p.nombre);
    const crearCon = async (
      nombre: string,
      cantidad: number,
      minimo: number | null,
      datos: object = {},
    ) => {
      const { id } = await crear(nombre, { unidadMedida: 'KG', ...datos });
      await poner(id, cantidad, minimo);
      return id;
    };

    it('trae lo que falta, primero lo más urgente', async () => {
      await crearCon('Al límite', 10, 10);
      await crearCon('Alcanza', 10.001, 10);
      await crearCon('Agotado sin mínimo', 0, null);
      await crearCon('Bajo', 6, 10);
      await crearCon('Casi nada', 0.001, 900_000_000);
      await crearCon('Crítico', 50, 100);
      await crearCon('Negativo', -2, 10);
      await crearCon('Sin mínimo', 1, null);
      await crearCon('Agotado', 0, 10);
      await crearCon('Zócalo agotado', 0, 5);
      const { productos, total, hayProductos } = await critico();
      expect(productos.map((p) => [p.nombre, p.nivel])).toEqual([
        ['Negativo', 'sin'],
        ['Agotado', 'sin'],
        ['Zócalo agotado', 'sin'],
        ['Agotado sin mínimo', 'sin'],
        ['Casi nada', 'critico'],
        ['Crítico', 'critico'],
        ['Bajo', 'bajo'],
        ['Al límite', 'bajo'],
      ]);
      expect({ total, hayProductos }).toEqual({ total: 8, hayProductos: true });
      expect(productos[5]).toMatchObject({ cantidad: '50', minimo: '100' });
    });

    it('filtra por categoría, con sus subcategorías, y por texto', async () => {
      const almacen = await crearCategoria('Almacén');
      const infusiones = await crearCategoria('Infusiones', almacen);
      await crearCon('Yerba', 1, 10, { categoriaId: infusiones });
      await crearCon('Fideos', 0, 10, { categoriaId: almacen });
      await crearCon('Té', 50, 10, { categoriaId: infusiones });
      await crearCon('Jabón', 0, 10);
      expect(await faltan({ categoria: almacen })).toEqual(['Fideos', 'Yerba']);
      expect(await faltan({ categoria: infusiones })).toEqual(['Yerba']);
      expect(await faltan({ buscar: 'jab' })).toEqual(['Jabón']);
    });

    it('no incluye los inactivos ni, si no falta nada, ninguno', async () => {
      const id = await crearCon('Viejo', 0, 10);
      await crearCon('Yerba', 50, 10);
      await prisma.producto.update({ where: { id }, data: { activo: false } });
      expect(await critico()).toMatchObject({
        productos: [],
        total: 0,
        hayProductos: true,
      });
    });

    it('cuenta cada variante por separado', async () => {
      const remera = await crear('Remera', {
        variantes: {
          atributos: ['Talle'],
          combinaciones: [{ valores: ['M'] }, { valores: ['L'] }],
        },
      });
      await poner(remera.variantes[0].id, 9, 3);
      await poner(remera.variantes[1].id, 1, 3);
      const { productos, total } = await critico();
      expect(total).toBe(1);
      expect(productos).toMatchObject([{ nombre: 'Remera', variante: 'L' }]);
    });

    it('con "todas", cuenta el producto una vez y dice en cuáles falta', async () => {
      const yerba = await crearCon('Yerba', 30, 10);
      const te = await crearCon('Té', 4, 10);
      const cafe = await crearCon('Café', 30, 10);
      const norte = await crearSucursal('Norte');
      await poner(yerba, 1, 10, norte);
      await poner(te, 8, 10, norte);
      await poner(cafe, 30, 10, norte);
      await elegirSucursal(null).expect(200);
      const { productos, total } = await critico();
      expect(total).toBe(2);
      // La yerba alcanza en total, pero en Norte es lo que peor está.
      expect(
        productos.map((p) => [
          p.nombre,
          p.sucursales.map((s) => [s.nombre, s.cantidad, s.minimo, s.nivel]),
        ]),
      ).toEqual([
        ['Yerba', [['Norte', '1', '10', 'critico']]],
        [
          'Té',
          [
            [expect.any(String), '4', '10', 'critico'],
            ['Norte', '8', '10', 'bajo'],
          ],
        ],
      ]);

      await elegirSucursal(central).expect(200);
      expect(await critico()).toMatchObject({
        total: 1,
        productos: [{ nombre: 'Té', cantidad: '4', sucursales: [] }],
      });
      const encargado = await conRol('ENCARGADO', [norte]);
      expect(await faltan({}, encargado)).toEqual(['Yerba', 'Té']);
    });

    it('pagina de a 20 sin perder el orden', async () => {
      const datos = Array.from({ length: 25 }, (_, i) => ({
        id: `critico-e2e-${i}`,
        cantidad: 25 - i,
      }));
      await prisma.producto.createMany({
        data: datos.map(({ id }) => ({
          id,
          negocioId,
          sku: id,
          nombre: 'Igual',
          unidadMedida: 'UNIDAD' as const,
          precioVenta: 10,
        })),
      });
      await prisma.stock.createMany({
        data: datos.map(({ id, cantidad }) => ({
          productoId: id,
          sucursalId: central,
          negocioId,
          cantidad,
          minimo: 100,
        })),
      });
      const [una, dos] = [await critico(), await critico({ pagina: 2 })];
      expect(una).toMatchObject({ total: 25, paginas: 2 });
      expect(
        [...una.productos, ...dos.productos].map((p) => Number(p.cantidad)),
      ).toEqual(datos.map((_, i) => i + 1));
    });

    it('no muestra lo de otra empresa y exige el permiso', async () => {
      await crearCon('Yerba', 0, 10);
      const otro = await registrar('otro');
      await crearEmpresa(otro, 'Kiosco');
      expect(await critico({}, otro)).toMatchObject({
        total: 0,
        hayProductos: false,
      });
      const empleado = await conRol('EMPLEADO', [central]);
      await prisma.rolPermiso.deleteMany({
        where: {
          negocioId,
          rol: { clave: 'EMPLEADO' },
          permiso: { codigo: 'stock.ver' },
        },
      });
      const res = await pedirCritico({}, empleado).expect(403);
      expect(res.body.permiso).toBe('stock.ver');
    });
  });

  describe('ubicación en el depósito (HU-02-43)', () => {
    const ubicar = (
      productoId: string,
      ubicacion: unknown,
      { sucursalId = central, token = dueno } = {},
    ) =>
      servidor()
        .put('/api/stock/ubicacion')
        .set('Authorization', `Bearer ${token}`)
        .send({ productoId, sucursalId, ubicacion });

    it('se carga, se cambia y se quita, y queda en el registro de actividad', async () => {
      const { id } = await crear('Yerba');
      const ver = async () => (await consultar()).productos[0].ubicacion;
      await ubicar(id, '  Góndola  3 ').expect(204);
      expect(await ver()).toBe('Góndola 3');
      // Sin cambios no se registra otra vez.
      await ubicar(id, 'Góndola 3').expect(204);
      await ubicar(id, '').expect(204);
      expect(await ver()).toBeNull();
      const registros = await prisma.auditoria.findMany({
        where: { negocioId, accion: 'stock.definir_ubicacion' },
        orderBy: { creadoEn: 'asc' },
      });
      expect(registros).toHaveLength(2);
      expect(registros[0]).toMatchObject({ entidadId: id, entidad: 'Yerba' });
      expect(JSON.stringify(registros[0])).toContain('Góndola 3');
    });

    it('es propia de cada sucursal', async () => {
      const { id } = await crear('Yerba');
      const norte = await crearSucursal('Norte');
      await ubicar(id, 'A1').expect(204);
      await ubicar(id, 'Fondo', { sucursalId: norte }).expect(204);
      await elegirSucursal(null).expect(200);
      const [yerba] = (await consultar({ orden: 'ubicacion' })).productos;
      expect(yerba.ubicacion).toBeNull();
      expect(yerba.sucursales.map((s) => s.ubicacion)).toEqual(['A1', 'Fondo']);
      expect(await nombres({ buscar: 'fondo' })).toEqual(['Yerba']);
      // La de otra sucursal no se busca.
      await elegirSucursal(central).expect(200);
      expect(await nombres({ buscar: 'fondo' })).toEqual([]);
      expect(await nombres({ buscar: 'yerba a1' })).toEqual(['Yerba']);

      const detalle = await servidor()
        .get(`/api/productos/${id}/detalle`)
        .set('Authorization', `Bearer ${dueno}`)
        .expect(200);
      expect(
        detalle.body.stock[0].sucursales.map(
          (s: { ubicacion: string }) => s.ubicacion,
        ),
      ).toEqual(['A1', 'Fondo']);
    });

    it('ordena como se recorre: el 2 antes que el 10, y al final los que no tienen', async () => {
      for (const [nombre, ubicacion] of [
        ['Azúcar', null],
        ['Café', 'Góndola 10'],
        ['Yerba', 'Góndola 2, estante 11'],
        ['Té', 'góndola 2, estante 3'],
      ] as const) {
        await ubicar((await crear(nombre)).id, ubicacion).expect(204);
      }
      expect(await nombres({ orden: 'ubicacion' })).toEqual([
        'Té',
        'Yerba',
        'Café',
        'Azúcar',
      ]);
      expect(await nombres()).toEqual(['Azúcar', 'Café', 'Té', 'Yerba']);
      const res = await pedir({ orden: 'precio' }).expect(400);
      expect(res.body.message.join()).toContain('El orden no es válido');
    });

    it('en las variantes, la tiene cada una', async () => {
      const remera = await crear('Remera', {
        variantes: {
          atributos: ['Talle'],
          combinaciones: [{ valores: ['S'] }, { valores: ['M'] }],
        },
      });
      await ubicar(remera.variantes[1].id, 'B4').expect(204);
      await ubicar(remera.id, 'B4').expect(404);
      expect(await nombres({ buscar: 'b4' })).toEqual(['Remera (M)']);
    });

    it('valida el texto, el permiso, la sucursal y la empresa', async () => {
      const { id } = await crear('Yerba');
      const norte = await crearSucursal('Norte');
      const largo = await ubicar(id, 'x'.repeat(61)).expect(400);
      expect(largo.body.message.join()).toContain('60 caracteres');
      await ubicar(id, 5).expect(400);
      await ubicar(id, undefined).expect(400);

      const empleado = await conRol('EMPLEADO', [central]);
      const res = await ubicar(id, 'A1', { token: empleado }).expect(403);
      expect(res.body.permiso).toBe('stock.ajustar');
      const encargado = await conRol('ENCARGADO', [central]);
      await ubicar(id, 'A1', { token: encargado }).expect(204);
      const ajena = await ubicar(id, 'A1', {
        token: encargado,
        sucursalId: norte,
      });
      expect(ajena.status).toBeGreaterThanOrEqual(400);

      const otro = await registrar('otro');
      const kiosco = await crearEmpresa(otro, 'Kiosco');
      const suya = await prisma.sucursal.findFirstOrThrow({
        where: { negocioId: kiosco },
      });
      await ubicar(id, 'Z9', { token: otro, sucursalId: suya.id }).expect(404);
      const [yerba] = (await consultar()).productos;
      expect(yerba.sucursales.map((s) => s.ubicacion)).toEqual(['A1', null]);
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
