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

type Lista = {
  productos: {
    id: string;
    nombre: string;
    stock: string | null;
    ubicacion: string | null;
    variantes: {
      variante: string;
      stock: string;
      ubicacion: string | null;
      encontrada: boolean;
    }[];
  }[];
  total: number;
  pagina: number;
  paginas: number;
  hayProductos: boolean;
};

describe('Listado de productos (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@listado-productos-e2e.test';
  const SUFIJO = ' listado-productos-e2e';
  const password = 'Segura123';

  let dueno: string;
  let negocioId: string;
  let central: string;

  const servidor = () => request(app.getHttpServer());
  const crear = async (nombre: string, datos: object = {}, token = dueno) => {
    const res = await servidor()
      .post('/api/productos')
      .set('Authorization', `Bearer ${token}`)
      .send({ nombre, unidadMedida: 'UNIDAD', precioVenta: 100, ...datos })
      .expect(201);
    return res.body as { id: string; variantes: { id: string }[] };
  };
  const pedir = (filtros: object = {}, token = dueno) =>
    servidor()
      .get('/api/productos')
      .query(filtros)
      .set('Authorization', `Bearer ${token}`);
  const listar = async (filtros: object = {}, token = dueno) =>
    (await pedir(filtros, token).expect(200)).body as Lista;
  const nombres = async (filtros: object = {}, token = dueno) =>
    (await listar(filtros, token)).productos.map((p) => p.nombre);
  // Sin movimientos, para probar solo el listado: se escribe directo.
  const ponerStock = (
    productoId: string,
    cantidad: number,
    sucursalId = central,
  ) =>
    prisma.stock.update({
      where: { productoId_sucursalId: { productoId, sucursalId } },
      data: { cantidad },
    });
  const elegirSucursal = (sucursalId: string | null, token = dueno) =>
    servidor()
      .put('/api/sucursales/activa')
      .set('Authorization', `Bearer ${token}`)
      .send({ sucursalId })
      .expect(200);
  const REMERA = {
    precioVenta: 1000,
    variantes: {
      atributos: ['Talle', 'Color'],
      combinaciones: [
        { valores: ['M', 'Rojo'], sku: 'REM-ROJA', codigosBarras: ['7790002'] },
        { valores: ['L', 'Azul'], precioVenta: 1200.5 },
      ],
    },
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
  const conRol = async (clave: ClaveRol) => {
    const token = await registrar(clave.toLowerCase());
    const rol = await prisma.rol.findFirstOrThrow({
      where: { negocioId, clave },
    });
    await prisma.usuario.update({
      where: { email: `${clave.toLowerCase()}${DOMINIO}` },
      data: { negocioId, rolId: rol.id },
    });
    return token;
  };
  const quitarPermiso = (clave: ClaveRol, codigo: string) =>
    prisma.rolPermiso.deleteMany({
      where: { negocioId, rol: { clave }, permiso: { codigo } },
    });
  const crearSucursal = async (nombre: string) => {
    const res = await servidor()
      .post('/api/sucursales')
      .set('Authorization', `Bearer ${dueno}`)
      .send({ nombre })
      .expect(201);
    return res.body.id as string;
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

  it('muestra los datos de cada producto, por nombre y sin el costo', async () => {
    const yerba = await crear('Yerba', {
      precioVenta: 2500.5,
      precioCosto: 987,
    });
    await crear('Azúcar', { unidadMedida: 'KG' });
    await ponerStock(yerba.id, 12);
    const lista = await listar();
    expect(lista).toMatchObject({
      total: 2,
      pagina: 1,
      paginas: 1,
      hayProductos: true,
    });
    expect(lista.productos).toEqual([
      expect.objectContaining({ nombre: 'Azúcar', stock: '0' }),
      {
        id: yerba.id,
        nombre: 'Yerba',
        sku: 'P-00001',
        unidadMedida: 'UNIDAD',
        activo: true,
        categoria: null,
        imagen: null,
        marca: null,
        precio: { desde: '2500.5', hasta: '2500.5' },
        stock: '12',
        reservado: '0',
        ubicacion: null,
        variantes: [],
      },
    ]);
    expect(JSON.stringify(lista)).not.toContain('987');
  });

  it('con variantes ocupa un solo lugar, con el stock total y el de cada una', async () => {
    const remera = await crear('Remera', REMERA);
    await ponerStock(remera.variantes[0].id, 3);
    await ponerStock(remera.variantes[1].id, 4);
    const lista = await listar();
    expect(lista.total).toBe(1);
    expect(lista.productos).toMatchObject([
      {
        nombre: 'Remera',
        precio: { desde: '1000', hasta: '1200.5' },
        stock: '7',
        variantes: [
          { variante: 'M / Rojo', stock: '3', encontrada: false },
          { variante: 'L / Azul', stock: '4', encontrada: false },
        ],
      },
    ]);
  });

  describe('búsqueda', () => {
    beforeEach(async () => {
      await crear('Remera', REMERA);
      await crear('Yerba Ñandú 100%', {
        sku: 'YER_1',
        codigosBarras: ['7790001'],
      });
      await crear('Azúcar', { sku: 'AZU-1' });
    });

    it.each([
      ['azucar', ['Azúcar']],
      ['ÑANDÚ yerba', ['Yerba Ñandú 100%']],
      ['azu-1', ['Azúcar']],
      ['7790001', ['Yerba Ñandú 100%']],
      ['7790002', ['Remera']],
      ['remera rojo', ['Remera']],
      // Las dos palabras tienen que ser de la misma variante.
      ['rojo azul', []],
      ['%', ['Yerba Ñandú 100%']],
      ['r_1', ['Yerba Ñandú 100%']],
      ['!', []],
      ["' OR 1=1", []],
      ['  ', ['Azúcar', 'Remera', 'Yerba Ñandú 100%']],
    ])('"%s"', async (buscar, esperados) => {
      expect(await nombres({ buscar })).toEqual(esperados);
    });

    it('señala la variante encontrada, y ninguna si es el producto entero', async () => {
      const encontradas = async (buscar: string) =>
        (await listar({ buscar })).productos[0].variantes
          .filter((v) => v.encontrada)
          .map((v) => v.variante);
      expect(await encontradas('rem-roja')).toEqual(['M / Rojo']);
      expect(await encontradas('7790002')).toEqual(['M / Rojo']);
      expect(await encontradas('remera')).toEqual([]);
    });
  });

  it('muestra los activos, salvo que se pidan los inactivos o todos', async () => {
    await crear('Yerba');
    const viejo = await crear('Viejo');
    await prisma.producto.update({
      where: { id: viejo.id },
      data: { activo: false },
    });
    expect(await nombres()).toEqual(['Yerba']);
    expect(await nombres({ estado: '' })).toEqual(['Yerba']);
    expect(await nombres({ estado: 'inactivos' })).toEqual(['Viejo']);
    expect(await nombres({ estado: 'todos' })).toEqual(['Viejo', 'Yerba']);
  });

  it('filtra por stock y ordena por nombre, precio o stock', async () => {
    const a = await crear('A', { precioVenta: 30 });
    const b = await crear('B', { precioVenta: 9 });
    const c = await crear('C', { precioVenta: 200 });
    await ponerStock(a.id, 10);
    await ponerStock(b.id, 9);
    await ponerStock(c.id, -1);
    await crear('D', { precioVenta: 200 });
    expect(await nombres({ stock: 'con' })).toEqual(['A', 'B']);
    expect(await nombres({ stock: 'sin' })).toEqual(['C', 'D']);
    expect(await nombres({ direccion: 'desc' })).toEqual(['D', 'C', 'B', 'A']);
    expect(await nombres({ orden: 'precio' })).toEqual(['B', 'A', 'C', 'D']);
    expect(await nombres({ orden: 'precio', direccion: 'desc' })).toEqual([
      'C',
      'D',
      'A',
      'B',
    ]);
    expect(await nombres({ orden: 'stock' })).toEqual(['C', 'D', 'B', 'A']);
  });

  it('pagina de a 20, sin repetir ni saltear, y no pasa de la última', async () => {
    await prisma.producto.createMany({
      data: Array.from({ length: 45 }, (_, i) => ({
        negocioId,
        sku: `S-${i}`,
        // Muchos con el mismo nombre y precio.
        nombre: `Producto ${i % 2}`,
        unidadMedida: 'UNIDAD' as const,
        precioVenta: 10,
      })),
    });
    const paginas = await Promise.all(
      [1, 2, 3].map((pagina) => listar({ pagina, orden: 'precio' })),
    );
    expect(paginas.map((p) => p.productos.length)).toEqual([20, 20, 5]);
    expect(paginas[0]).toMatchObject({ total: 45, paginas: 3 });
    const ids = paginas.flatMap((p) => p.productos.map((x) => x.id));
    expect(new Set(ids).size).toBe(45);
    expect(await listar({ pagina: 9 })).toMatchObject({ pagina: 3 });
  });

  it('distingue no tener productos de no encontrar ninguno', async () => {
    expect(await listar()).toEqual({
      productos: [],
      total: 0,
      pagina: 1,
      paginas: 1,
      hayProductos: false,
    });
    await crear('Yerba');
    expect(await listar({ buscar: 'zapato' })).toMatchObject({
      total: 0,
      hayProductos: true,
    });
  });

  it('filtra por nivel de stock y señala la variante que lo cumple', async () => {
    const yerba = await crear('Yerba');
    await crear('Fideos');
    const remera = await crear('Remera', {
      variantes: {
        atributos: ['Talle'],
        combinaciones: [{ valores: ['M'] }, { valores: ['L'] }],
      },
    });
    const poner = (productoId: string, cantidad: number, minimo: number) =>
      prisma.stock.updateMany({
        where: { productoId },
        data: { cantidad, minimo },
      });
    await poner(yerba.id, 8, 10);
    await poner(remera.variantes[0].id, 2, 10);
    await poner(remera.variantes[1].id, 50, 10);
    expect(await nombres({ stock: 'bajo' })).toEqual(['Yerba']);
    const { productos } = await listar({ stock: 'critico' });
    expect(productos).toMatchObject([
      {
        nombre: 'Remera',
        variantes: [
          { variante: 'M', encontrada: true },
          { variante: 'L', encontrada: false },
        ],
      },
    ]);
    expect(await nombres({ stock: 'critico', buscar: 'yerba' })).toEqual([]);
  });

  it('el stock es el de la sucursal elegida; con todas, la suma', async () => {
    const { id } = await crear('Yerba');
    const norte = await crearSucursal('Norte');
    await ponerStock(id, 5);
    await ponerStock(id, 2, norte);
    const stock = async (token = dueno) =>
      Number((await listar({}, token)).productos[0].stock);
    await elegirSucursal(null);
    expect(await stock()).toBe(7);
    await elegirSucursal(norte);
    expect(await stock()).toBe(2);

    // Los demás roles, solo en las que tienen asignadas.
    const encargado = await conRol('ENCARGADO');
    expect((await listar({}, encargado)).productos[0].stock).toBeNull();
    const usuario = await prisma.usuario.findUniqueOrThrow({
      where: { email: `encargado${DOMINIO}` },
    });
    await prisma.usuarioSucursal.create({
      data: { usuarioId: usuario.id, sucursalId: central, negocioId },
    });
    expect(await stock(encargado)).toBe(5);
  });

  it('muestra la ubicación, busca y ordena por ella en la sucursal elegida (HU-02-43)', async () => {
    const ubicar = (
      productoId: string,
      ubicacion: string,
      sucursalId = central,
    ) =>
      prisma.stock.update({
        where: { productoId_sucursalId: { productoId, sucursalId } },
        data: { ubicacion },
      });
    const { id: yerba } = await crear('Yerba');
    await crear('Azúcar');
    const { id: cafe } = await crear('Café');
    const remera = await crear('Remera', REMERA);
    await ubicar(yerba, 'Estante 10');
    await ubicar(cafe, 'Estante 9');
    await ubicar(remera.variantes[0].id, 'Perchero');
    await ubicar(remera.variantes[1].id, 'Estante 1');

    expect(await nombres({ orden: 'ubicacion' })).toEqual([
      'Remera',
      'Café',
      'Yerba',
      'Azúcar',
    ]);
    expect(await nombres({ orden: 'ubicacion', direccion: 'desc' })).toEqual([
      'Yerba',
      'Café',
      'Remera',
      'Azúcar',
    ]);
    const { productos } = await listar({ buscar: 'perchero' });
    expect(productos).toMatchObject([
      {
        nombre: 'Remera',
        ubicacion: null,
        variantes: [
          { ubicacion: 'Perchero', encontrada: true },
          { ubicacion: 'Estante 1', encontrada: false },
        ],
      },
    ]);
    expect((await listar({ buscar: 'yerba' })).productos[0].ubicacion).toBe(
      'Estante 10',
    );

    const norte = await crearSucursal('Norte');
    await elegirSucursal(norte);
    expect(await nombres({ buscar: 'estante' })).toEqual([]);
    // Con todas, cada una tiene la suya: van por nombre.
    await elegirSucursal(null);
    expect(await nombres({ orden: 'ubicacion' })).toEqual([
      'Azúcar',
      'Café',
      'Remera',
      'Yerba',
    ]);
  });

  describe('permisos', () => {
    it('sin permiso para ver el stock, no se muestra ni se deduce', async () => {
      const empleado = await conRol('EMPLEADO');
      await crear('Remera', REMERA);
      await quitarPermiso('EMPLEADO', 'stock.ver');
      const { productos } = await listar({}, empleado);
      expect(productos[0].stock).toBeNull();
      expect(productos[0].variantes[0].stock).toBeNull();
      await prisma.stock.updateMany({
        where: { negocioId },
        data: { ubicacion: 'Perchero' },
      });
      expect(await nombres({ buscar: 'perchero' }, empleado)).toEqual([]);
      for (const filtros of [
        { stock: 'sin' },
        { orden: 'stock' },
        { orden: 'ubicacion' },
      ]) {
        const res = await pedir(filtros, empleado).expect(403);
        expect(res.body.permiso).toBe('stock.ver');
      }
    });

    it('sin permiso para ver productos, no se listan', async () => {
      const empleado = await conRol('EMPLEADO');
      await quitarPermiso('EMPLEADO', 'productos.ver');
      await pedir({}, empleado).expect(403);
    });
  });

  it('no muestra los productos de otra empresa', async () => {
    await crear('Yerba', { codigosBarras: ['7790001'] });
    const otro = await registrar('otro');
    await crearEmpresa(otro, 'Kiosco');
    expect(await listar({ estado: 'todos' }, otro)).toMatchObject({
      total: 0,
      hayProductos: false,
    });
    expect(await nombres({ buscar: '7790001' }, otro)).toEqual([]);
  });

  it.each([
    [{ orden: 'costo' }, 'El orden no es válido'],
    [{ direccion: 'arriba' }, 'La dirección del orden no es válida'],
    [{ estado: 'x' }, 'El estado no es válido'],
    [{ stock: 'normal' }, 'El nivel de stock no es válido'],
    [{ pagina: 0 }, 'La página no es válida'],
    [{ pagina: 'dos' }, 'La página no es válida'],
    [{ buscar: 'x'.repeat(101) }, 'no puede superar los 100 caracteres'],
  ])('rechaza %j', async (filtros, mensaje) => {
    const res = await pedir(filtros).expect(400);
    expect(res.body.message.join()).toContain(mensaje);
  });

  // Lo que se escanea en el buscador (HU-02-20).
  describe('por código', () => {
    const escanear = (codigo: unknown, token = dueno) =>
      servidor()
        .get('/api/productos/por-codigo')
        .query({ codigo })
        .set('Authorization', `Bearer ${token}`);

    it('encuentra el que coincide exactamente, no los parecidos', async () => {
      const yerba = await crear('Yerba', { codigosBarras: ['779', '779A'] });
      await crear('Yerba grande', { codigosBarras: ['7790'] });
      expect((await escanear('779').expect(200)).body).toEqual({
        id: yerba.id,
      });
      expect((await escanear(' 779a ').expect(200)).body.id).toBe(yerba.id);
      const nada = await escanear('77').expect(404);
      expect(nada.body).toMatchObject({
        codigo: 'CODIGO_SIN_PRODUCTO',
        message: 'Ningún producto tiene el código 77',
      });
    });

    it('con el de una variante, lleva al producto que la agrupa', async () => {
      const remera = await crear('Remera', REMERA);
      expect((await escanear('7790002')).body.id).toBe(remera.id);
      expect((await escanear('REM-ROJA')).body.id).toBe(remera.id);
    });

    it('si ningún código coincide, busca por SKU', async () => {
      const yerba = await crear('Yerba', { sku: 'YER' });
      expect((await escanear('YER')).body.id).toBe(yerba.id);
      const te = await crear('Té', { codigosBarras: ['YER'] });
      expect((await escanear('YER')).body.id).toBe(te.id);
    });

    it('entre uno inactivo y uno activo, va el activo', async () => {
      const viejo = await crear('Viejo', { codigosBarras: ['ABC1'] });
      await prisma.producto.update({
        where: { id: viejo.id },
        data: { activo: false },
      });
      expect((await escanear('ABC1')).body.id).toBe(viejo.id);
      const nuevo = await crear('Nuevo', { codigosBarras: ['ABC1'] });
      await prisma.producto.update({
        where: { id: viejo.id },
        data: { descripcion: 'Modificado después' },
      });
      expect((await escanear('ABC1')).body.id).toBe(nuevo.id);
    });

    it('no busca en otras empresas ni acepta un código vacío', async () => {
      await crear('Yerba', { codigosBarras: ['779'] });
      const otro = await registrar('otro');
      await crearEmpresa(otro, 'Kiosco');
      await escanear('779', otro).expect(404);
      await escanear('  ').expect(400);
      await escanear(undefined).expect(400);
    });
  });
});
