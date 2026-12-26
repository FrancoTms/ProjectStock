import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { readSheet } from 'read-excel-file/node';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import type { ClaveRol } from './../src/permisos/catalogo.js';
import { cargarPlanes } from './../src/planes/cargar-planes.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { borrarEmpresas } from './borrar-empresas.js';
import { borrarUsuarios } from './borrar-usuarios.js';
import { verificarCorreo } from './verificar-correo.js';

type Valores = { costo: string; venta: string; ganancia: string };
type Grupo = Valores & { id: string | null; nombre: string };
type Totales = {
  total: Valores;
  porSucursal: Grupo[];
  porCategoria: Grupo[];
  porMarca: Grupo[];
  productos: number;
  inactivos: number;
  sinCosto: number;
  negativos: number;
};

const valores = ({ costo, venta, ganancia }: Valores) => [
  costo,
  venta,
  ganancia,
];
const porNombre = (grupos: Grupo[]) =>
  grupos.map((g) => [g.nombre, ...valores(g)]);

describe('Valorización del inventario (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@valorizacion-e2e.test';
  const SUFIJO = ' valorizacion-e2e';
  const password = 'Segura123';

  let dueno: string;
  let negocioId: string;
  let central: string;

  const servidor = () => request(app.getHttpServer());
  // Con ese stock en la sucursal central.
  const crear = async (nombre: string, stock: number, datos: object = {}) => {
    const res = await servidor()
      .post('/api/productos')
      .set('Authorization', `Bearer ${dueno}`)
      .send({ nombre, unidadMedida: 'UNIDAD', precioVenta: 100, ...datos })
      .expect(201);
    const { id } = res.body as { id: string };
    if (stock) await sumar(id, stock);
    return id;
  };
  const sumar = (productoId: string, cantidad: number, sucursalId = central) =>
    servidor()
      .post('/api/stock/carga-inicial')
      .set('Authorization', `Bearer ${dueno}`)
      .send({ sucursalId, productos: [{ productoId, cantidad }] })
      .expect(204);
  const pedir = (ruta: string, filtros: object = {}, token = dueno) =>
    servidor()
      .get(`/api/stock/valorizacion${ruta}`)
      .query(filtros)
      .set('Authorization', `Bearer ${token}`);
  const totales = async (filtros: object = {}, token = dueno) =>
    (await pedir('', filtros, token).expect(200)).body as Totales;
  const aparte = async (motivo: string, filtros: object = {}) =>
    (await pedir('/aparte', { motivo, ...filtros }).expect(200)).body;
  const elegirSucursal = (sucursalId: string | null) =>
    prisma.usuario.update({
      where: { email: `dueno${DOMINIO}` },
      data: { sucursalActivaId: sucursalId },
    });
  // Como si se hubiera vendido sin stock.
  const dejarEn = (
    productoId: string,
    cantidad: number,
    sucursalId = central,
  ) =>
    prisma.stock.update({
      where: { productoId_sucursalId: { productoId, sucursalId } },
      data: { cantidad },
    });
  const crearCategoria = async (nombre: string, categoriaPadreId?: string) => {
    const res = await servidor()
      .post('/api/categorias')
      .set('Authorization', `Bearer ${dueno}`)
      .send({ nombre, categoriaPadreId })
      .expect(201);
    return res.body.id as string;
  };
  const crearSucursal = async (nombre: string) => {
    const res = await servidor()
      .post('/api/sucursales')
      .set('Authorization', `Bearer ${dueno}`)
      .send({ nombre })
      .expect(201);
    return res.body.id as string;
  };
  const ingresar = async (nombre: string) => {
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
  const conRol = async (clave: ClaveRol, sucursalIds: string[]) => {
    const token = await ingresar(clave.toLowerCase());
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
    return { token, rolId: rol.id };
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
    dueno = await ingresar('dueno');
    negocioId = await crearEmpresa(dueno, 'Almacén');
    await cambiarPlan('COMPLETO');
    ({ id: central } = await prisma.sucursal.findFirstOrThrow({
      where: { negocioId },
    }));
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  it('sin stock da cero', async () => {
    await crear('Yerba', 0, { precioCosto: 60 });
    expect(await totales()).toEqual({
      total: { costo: '0', venta: '0', ganancia: '0' },
      porSucursal: [],
      porCategoria: [],
      porMarca: [],
      productos: 0,
      inactivos: 0,
      sinCosto: 0,
      negativos: 0,
    });
  });

  it('suma a costo y a venta, con la ganancia potencial', async () => {
    await crear('Yerba', 10, { precioCosto: 60 });
    // 0,25 kg a 1000,50 son 250,13.
    await crear('Queso', 0.25, {
      unidadMedida: 'KG',
      precioVenta: 2000,
      precioCosto: 1000.5,
    });
    const res = await totales();
    expect(valores(res.total)).toEqual(['850.13', '1500', '649.87']);
    expect(res.productos).toBe(2);
  });

  it('usa el último costo', async () => {
    const yerba = await crear('Yerba', 10, { precioCosto: 60 });
    await prisma.producto.update({
      where: { id: yerba },
      data: { precioCosto: 120 },
    });
    // Se vende por debajo del costo: la ganancia es negativa.
    expect(valores((await totales()).total)).toEqual(['1200', '1000', '-200']);
  });

  it('por sucursal, categoría y marca, y con esos filtros', async () => {
    const norte = await crearSucursal('Norte');
    const ropa = await crearCategoria('Ropa');
    const remeras = await crearCategoria('Remeras', ropa);
    const gorra = await crear('Gorra', 1, {
      precioCosto: 10,
      categoriaId: ropa,
      marca: 'Nike',
    });
    await crear('Lisa', 2, { precioCosto: 20, categoriaId: remeras });
    await crear('Yerba', 3, { precioCosto: 50 });
    await sumar(gorra, 4, norte);

    const res = await totales();
    expect(valores(res.total)).toEqual(['240', '1000', '760']);
    const { nombre } = await prisma.sucursal.findUniqueOrThrow({
      where: { id: central },
    });
    expect(porNombre(res.porSucursal)).toEqual([
      [nombre, '200', '600', '400'],
      ['Norte', '40', '400', '360'],
    ]);
    expect(porNombre(res.porCategoria)).toEqual([
      ['Sin categoría', '150', '300', '150'],
      ['Ropa', '50', '500', '450'],
      ['Ropa › Remeras', '40', '200', '160'],
    ]);
    expect(porNombre(res.porMarca)).toEqual([
      ['Sin marca', '190', '500', '310'],
      ['Nike', '50', '500', '450'],
    ]);
    // Está en las dos sucursales, pero es uno solo.
    expect(res.productos).toBe(3);

    const costo = async (filtros: object) =>
      (await totales(filtros)).total.costo;
    expect(await costo({ sucursal: norte })).toBe('40');
    // Con las subcategorías.
    expect(await costo({ categoria: ropa })).toBe('90');
    expect(await costo({ categoria: remeras })).toBe('40');
    expect(await costo({ marca: res.porMarca[1].id })).toBe('50');
    // La elegida en la barra superior.
    await elegirSucursal(norte);
    expect(await costo({})).toBe('40');
    await pedir('', { sucursal: 'x' }).expect(400);
  });

  it('las variantes suman en la categoría y la marca del producto que las agrupa', async () => {
    const ropa = await crearCategoria('Ropa');
    const res = await servidor()
      .post('/api/productos')
      .set('Authorization', `Bearer ${dueno}`)
      .send({
        nombre: 'Remera',
        unidadMedida: 'UNIDAD',
        precioVenta: 100,
        precioCosto: 40,
        categoriaId: ropa,
        marca: 'Nike',
        variantes: {
          atributos: ['Talle'],
          combinaciones: [
            { valores: ['S'] },
            { valores: ['M'], precioVenta: 150 },
          ],
        },
      })
      .expect(201);
    const [s, m] = res.body.variantes as { id: string }[];
    await sumar(s.id, 1);
    await sumar(m.id, 2);
    const { total, porCategoria, porMarca } = await totales({
      categoria: ropa,
    });
    expect(valores(total)).toEqual(['120', '400', '280']);
    expect(porCategoria.map((c) => c.nombre)).toEqual(['Ropa']);
    expect(porMarca.map((c) => c.nombre)).toEqual(['Nike']);
  });

  it('los que no tienen costo van aparte y no suman', async () => {
    const norte = await crearSucursal('Norte');
    await crear('Yerba', 10, { precioCosto: 60 });
    const te = await crear('Té', 5);
    await sumar(te, 2, norte);
    // Sin stock no hay nada que valorizar. En 0 está cargado.
    await crear('Café', 0);
    await crear('Muestra', 1, { precioCosto: 0 });
    const res = await totales();
    expect(valores(res.total)).toEqual(['600', '1100', '500']);
    expect([res.productos, res.sinCosto]).toEqual([2, 1]);
    const lista = await aparte('SIN_COSTO');
    expect(lista).toMatchObject({ total: 1, pagina: 1, paginas: 1 });
    expect(lista.productos).toHaveLength(1);
    expect(lista.productos[0]).toMatchObject({
      id: te,
      productoId: te,
      nombre: 'Té',
      cantidad: '7',
      activo: true,
      sucursales: [
        { id: central, cantidad: '5' },
        { id: norte, cantidad: '2' },
      ],
    });
    // Con una sola sucursal, sin el detalle.
    const deNorte = await aparte('SIN_COSTO', { sucursal: norte });
    expect(deNorte.productos[0]).toMatchObject({
      cantidad: '2',
      sucursales: [],
    });
    await pedir('/aparte').expect(400);
  });

  it('el stock negativo no resta y se informa', async () => {
    const norte = await crearSucursal('Norte');
    const yerba = await crear('Yerba', 10, { precioCosto: 60 });
    await dejarEn(yerba, -4, norte);
    const te = await crear('Té', 0);
    await dejarEn(te, -1);
    const res = await totales();
    expect(valores(res.total)).toEqual(['600', '1000', '400']);
    // El que no tiene costo pero está en negativo cuenta una sola vez, acá.
    expect([res.negativos, res.sinCosto]).toEqual([2, 0]);
    const { productos } = await aparte('NEGATIVO');
    expect(productos).toHaveLength(2);
    expect(productos[0]).toMatchObject({ id: te, cantidad: '-1' });
    expect(productos[1]).toMatchObject({
      id: yerba,
      cantidad: '-4',
      sucursales: [{ id: norte, cantidad: '-4' }],
    });
  });

  it('un producto inactivo con stock sigue sumando', async () => {
    const yerba = await crear('Yerba', 10, { precioCosto: 60 });
    await prisma.producto.update({
      where: { id: yerba },
      data: { activo: false },
    });
    const res = await totales();
    expect(res.total.costo).toBe('600');
    expect([res.productos, res.inactivos]).toEqual([1, 1]);
  });

  it('se exporta con los totales, el detalle y lo que va aparte', async () => {
    const ropa = await crearCategoria('Ropa');
    await crear('Gorra', 2, {
      precioCosto: 10.5,
      categoriaId: ropa,
      marca: 'Nike',
    });
    await crear('Yerba', 3, { precioCosto: 50 });
    await crear('Té', 5);
    const cafe = await crear('Café', 0, { precioCosto: 5 });
    await dejarEn(cafe, -2);
    const exportar = async (filtros: object = {}) => {
      const res = await pedir('/excel', filtros)
        .buffer()
        .parse((r, listo) => {
          const partes: Buffer[] = [];
          r.on('data', (parte: Buffer) => partes.push(parte));
          r.on('end', () => listo(null, Buffer.concat(partes)));
        })
        .expect(200);
      expect(res.headers['content-disposition']).toContain('valorizacion.xlsx');
      return (hoja: string) => readSheet(res.body as Buffer, hoja);
    };
    const leer = await exportar();
    expect(await leer('Por categoría')).toEqual([
      ['Categoría', 'Valor a costo', 'Valor a venta', 'Ganancia potencial'],
      ['Sin categoría', 150, 300, 150],
      ['Ropa', 21, 200, 179],
      ['Total', 171, 500, 329],
    ]);
    expect((await leer('Por sucursal')).at(-1)).toEqual([
      'Total',
      171,
      500,
      329,
    ]);
    expect((await leer('Por marca')).map(([nombre]) => nombre)).toEqual([
      'Marca',
      'Sin marca',
      'Nike',
      'Total',
    ]);
    const detalle = await leer('Detalle');
    expect(detalle).toHaveLength(3);
    expect(detalle[1][0]).toBe('Gorra');
    expect(detalle[1].slice(2, 5)).toEqual(['Ropa', 'Nike', 'Activo']);
    expect(detalle[1].slice(6)).toEqual([2, 'unidad', 10.5, 100, 21, 200, 179]);
    const sinCosto = await leer('Sin costo');
    expect(sinCosto.slice(1).map((f) => [f[0], f[6]])).toEqual([['Té', 5]]);
    const negativos = await leer('Stock negativo');
    expect(negativos.slice(1).map((f) => [f[0], f[6]])).toEqual([['Café', -2]]);

    const deRopa = await exportar({ categoria: ropa });
    expect(await deRopa('Detalle')).toHaveLength(2);
  });

  it('pide los dos permisos, y solo muestra las sucursales donde trabaja', async () => {
    const norte = await crearSucursal('Norte');
    const yerba = await crear('Yerba', 10, { precioCosto: 60 });
    await sumar(yerba, 2, norte);
    const { token, rolId } = await conRol('ENCARGADO', [norte]);
    const suyo = await totales({}, token);
    expect(suyo.total.costo).toBe('120');
    expect(suyo.porSucursal.map((s) => s.id)).toEqual([norte]);
    for (const ruta of ['', '/aparte', '/excel']) {
      const ajena = await pedir(
        ruta,
        {
          sucursal: central,
          ...(ruta === '/aparte' && { motivo: 'NEGATIVO' }),
        },
        token,
      ).expect(403);
      expect(ajena.body.codigo ?? 'archivo').toBe('SIN_ACCESO_SUCURSAL');
    }
    await prisma.rolPermiso.deleteMany({
      where: { rolId, permiso: { codigo: 'costos.ver' } },
    });
    const sinCostos = await pedir('', {}, token).expect(403);
    expect(sinCostos.body).toMatchObject({
      codigo: 'SIN_PERMISO',
      permiso: 'costos.ver',
    });
  });

  it('sin sucursales asignadas no muestra nada', async () => {
    await crear('Yerba', 10, { precioCosto: 60 });
    const { token } = await conRol('ENCARGADO', []);
    expect((await totales({}, token)).total.costo).toBe('0');
  });

  it('no mezcla empresas', async () => {
    await crear('Yerba', 10, { precioCosto: 60 });
    const otro = await ingresar('otro');
    const ajeno = await crearEmpresa(otro, 'Kiosco');
    await prisma.suscripcion.update({
      where: { negocioId: ajeno },
      data: { plan: { connect: { codigo: 'COMPLETO' } } },
    });
    expect((await totales({}, otro)).productos).toBe(0);
    await pedir('', { sucursal: central }, otro).expect(403);
  });

  it('depende del plan', async () => {
    await cambiarPlan('INTERMEDIO');
    await pedir('').expect(200);
    await cambiarPlan('BASICO');
    for (const ruta of ['', '/aparte', '/excel']) {
      const { body } = await pedir(ruta).expect(403);
      expect(body.codigo).toBe('FUNCION_NO_INCLUIDA');
    }
  });
});
