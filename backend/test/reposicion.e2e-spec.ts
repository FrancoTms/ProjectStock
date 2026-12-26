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

type Renglon = {
  productoId: string;
  sucursalId: string;
  sucursal: string;
  producto: { id: string; nombre: string; variante: string | null };
  categoria: { id: string; nombre: string } | null;
  marca: { id: string; nombre: string } | null;
  porLlegar: { cantidad: string } | null;
  sugerida: string;
  traer: { sucursalId: string; sucursal: string; cantidad: string }[];
};
type Lista = {
  productos: Renglon[];
  total: number;
  cubiertos: number;
  sinLimites: number;
};
// [cantidad, mínimo, máximo]
type Stock = [number, (number | null)?, (number | null)?];

describe('Sugerencia de reposición (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@reposicion-e2e.test';
  const SUFIJO = ' reposicion-e2e';
  const password = 'Segura123';
  const RUTA = '/stock/reposicion';

  let dueno: string;
  let negocioId: string;
  let central: string;
  let norte: string;

  const servidor = () => request(app.getHttpServer());
  const como = (token: string) => ({
    get: (url: string) =>
      servidor().get(`/api${url}`).set('Authorization', `Bearer ${token}`),
    post: (url: string, datos: object = {}) =>
      servidor()
        .post(`/api${url}`)
        .set('Authorization', `Bearer ${token}`)
        .send(datos),
    put: (url: string, datos: object = {}) =>
      servidor()
        .put(`/api${url}`)
        .set('Authorization', `Bearer ${token}`)
        .send(datos),
  });
  const poner = (
    productoId: string,
    sucursalId: string,
    [cantidad, minimo = null, maximo = null]: Stock,
  ) =>
    prisma.stock.update({
      where: { productoId_sucursalId: { productoId, sucursalId } },
      data: { cantidad, minimo, maximo },
    });
  // Con lo que hay en el Centro. En las demás queda en 0, sin mínimo ni máximo.
  const crear = async (nombre: string, stock: Stock, datos: object = {}) => {
    const res = await como(dueno)
      .post('/productos', {
        nombre,
        unidadMedida: 'UNIDAD',
        precioVenta: 100,
        ...datos,
      })
      .expect(201);
    const { id } = res.body as { id: string };
    await poner(id, central, stock);
    return id;
  };
  const enviar = async (
    productoId: string,
    cantidad: number,
    origenId = norte,
    destinoId = central,
  ) =>
    (
      await como(dueno)
        .post('/stock/transferencias', {
          origenId,
          destinoId,
          productos: [{ productoId, cantidad }],
        })
        .expect(201)
    ).body.id as string;
  const lista = async (token = dueno, filtros = '') =>
    (await como(token).get(`${RUTA}${filtros}`).expect(200)).body as Lista;
  const cantidades = ({ productos }: Lista) =>
    productos.map((p) => [p.producto.nombre, p.sugerida]);
  const elegir = (sucursalId: string | null, token = dueno) =>
    como(token).put('/sucursales/activa', { sucursalId }).expect(200);
  const cambiarPlan = (codigo: string) =>
    prisma.suscripcion.update({
      where: { negocioId },
      data: { plan: { connect: { codigo } } },
    });
  const exportar = async (productos: object[], token = dueno) => {
    const res = await como(token)
      .post(`${RUTA}/excel`, { productos })
      .buffer()
      .parse((r, listo) => {
        const partes: Buffer[] = [];
        r.on('data', (parte: Buffer) => partes.push(parte));
        r.on('end', () => listo(null, Buffer.concat(partes)));
      })
      .expect(200);
    expect(res.headers['content-disposition']).toContain('reposicion.xlsx');
    return readSheet(res.body as Buffer, 'Reposición');
  };
  const crearSucursal = async (nombre: string) =>
    (await como(dueno).post('/sucursales', { nombre }).expect(201)).body
      .id as string;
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
    await prisma.sucursal.update({
      where: { id: central },
      data: { nombre: 'Centro' },
    });
    norte = await crearSucursal('Norte');
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  it('sugiere llegar al máximo o, si no hay, al doble del mínimo; lo más urgente primero', async () => {
    await elegir(central);
    await crear('Arroz', [5, 5, 20]);
    await crear('Fideos', [2, 5]);
    await crear('Yerba', [0, 4, 10]);
    await crear('Aceite', [-3, 4, 10]);
    await crear('Queso', [0.5, 1.25], { unidadMedida: 'KG' });
    // Por encima del mínimo, no.
    await crear('Harina', [6, 5, 20]);
    // Ya está en el máximo.
    await crear('Sal', [5, 5, 5]);
    // No se sabe cuánto pedir.
    await crear('Vela', [0]);
    await crear('Pila', [0, 0]);
    // Sin mínimo, pero con máximo.
    await crear('Azúcar', [0, null, 6]);
    const inactivo = await crear('Viejo', [0, 5, 10]);
    await prisma.producto.update({
      where: { id: inactivo },
      data: { activo: false },
    });

    const reposicion = await lista();
    expect(cantidades(reposicion)).toEqual([
      ['Aceite', '13'],
      ['Azúcar', '6'],
      ['Yerba', '10'],
      ['Fideos', '8'],
      ['Queso', '2'],
      ['Arroz', '15'],
    ]);
    expect(reposicion).toMatchObject({ total: 6, cubiertos: 0, sinLimites: 2 });
  });

  it('descuenta lo que está por llegar, y si alcanza no lo pide', async () => {
    const yerba = await crear('Yerba', [2, 5, 20]);
    const arroz = await crear('Arroz', [0, 5]);
    await poner(yerba, norte, [30]);
    await poner(arroz, norte, [30]);
    await elegir(central);
    await enviar(yerba, 4);
    await enviar(yerba, 3);
    const id = await enviar(arroz, 10);

    const reposicion = await lista();
    expect(cantidades(reposicion)).toEqual([['Yerba', '11']]);
    expect(reposicion.productos[0].porLlegar).toMatchObject({ cantidad: '7' });
    expect(reposicion).toMatchObject({ total: 1, cubiertos: 1 });

    // Si no va a llegar, hay que pedirlo.
    await como(dueno)
      .post(`/stock/transferencias/${id}/cancelacion`)
      .expect(204);
    expect(cantidades(await lista())).toEqual([
      ['Arroz', '10'],
      ['Yerba', '11'],
    ]);
  });

  it('si a otra sucursal le sobra, sugiere traerlo, sin repartirlo dos veces', async () => {
    const sur = await crearSucursal('Sur');
    const yerba = await crear('Yerba', [0, 5, 10]);
    await poner(yerba, norte, [2, 5, 10]);
    // Le sobran 12: lo que pasa de su máximo.
    await poner(yerba, sur, [32, 5, 20]);
    // Sin máximo, lo que pasa del doble de su mínimo.
    const arroz = await crear('Arroz', [1, 5, 10]);
    await poner(arroz, norte, [13, 5]);
    await poner(arroz, sur, [9, 5]);
    // Sin límites no se sabe si le sobra.
    const sal = await crear('Sal', [3, 5, 10]);
    await poner(sal, norte, [100]);
    await poner(sal, sur, [6, 5, 10]);

    const { productos } = await lista();
    const traer = productos.map((p) => [
      p.producto.nombre,
      p.sucursal,
      p.sugerida,
      p.traer.map((t) => [t.sucursal, t.cantidad]),
    ]);
    expect(traer).toEqual([
      ['Yerba', 'Centro', '10', [['Sur', '10']]],
      ['Arroz', 'Centro', '9', [['Norte', '3']]],
      ['Yerba', 'Norte', '8', [['Sur', '2']]],
      ['Sal', 'Centro', '7', []],
    ]);

    // Con una elegida arriba, solo lo que le falta a esa.
    await elegir(norte);
    expect((await lista()).productos.map((p) => p.traer[0].cantidad)).toEqual([
      '8',
    ]);
  });

  it('puede traer de varias, primero de la que más le sobra', async () => {
    const sur = await crearSucursal('Sur');
    const yerba = await crear('Yerba', [0, 5, 10]);
    await poner(yerba, norte, [13, 5, 10]);
    await poner(yerba, sur, [14, 5, 10]);
    const { productos } = await lista();
    expect(productos[0].traer).toEqual([
      { sucursalId: sur, sucursal: 'Sur', cantidad: '4' },
      { sucursalId: norte, sucursal: 'Norte', cantidad: '3' },
    ]);
  });

  it('no sugiere traer sin el plan, sin el permiso o de donde no trabaja', async () => {
    const yerba = await crear('Yerba', [0, 5, 10]);
    await poner(yerba, norte, [50, 5, 10]);
    const traer = async (token = dueno) =>
      (await lista(token)).productos.map((p) => p.traer.length);
    expect(await traer()).toEqual([1]);

    // El empleado no puede transferir.
    expect(await traer(await conRol('EMPLEADO', [central, norte]))).toEqual([
      0,
    ]);
    // El encargado sí, pero no trabaja en el Norte.
    const encargado = await conRol('ENCARGADO', [central]);
    expect(await traer(encargado)).toEqual([0]);

    await prisma.sucursal.update({
      where: { id: norte },
      data: { soloConsulta: true },
    });
    expect(await traer()).toEqual([0]);
    await prisma.sucursal.update({
      where: { id: norte },
      data: { soloConsulta: false },
    });
    await cambiarPlan('INTERMEDIO');
    expect(await traer()).toEqual([0]);
  });

  it('filtra por categoría y marca, y las variantes llevan las del producto que las agrupa', async () => {
    const crearCategoria = async (nombre: string, categoriaPadreId?: string) =>
      (
        await como(dueno)
          .post('/categorias', { nombre, categoriaPadreId })
          .expect(201)
      ).body.id as string;
    const ropa = await crearCategoria('Ropa');
    const remeras = await crearCategoria('Remeras', ropa);
    await elegir(central);
    await crear('Yerba', [0, 5, 10]);
    const { body } = await como(dueno)
      .post('/productos', {
        nombre: 'Remera',
        unidadMedida: 'UNIDAD',
        precioVenta: 100,
        categoriaId: remeras,
        marca: 'Nike',
        variantes: {
          atributos: ['Talle'],
          combinaciones: [{ valores: ['S'] }, { valores: ['M'] }],
        },
      })
      .expect(201);
    const [s, m] = body.variantes.map((v: { id: string }) => v.id);
    await poner(s, central, [1, 3]);
    await poner(m, central, [9, 3]);

    const { productos } = await lista(dueno, `?categoria=${ropa}`);
    expect(productos).toEqual([
      expect.objectContaining({
        productoId: s,
        producto: expect.objectContaining({ id: body.id, variante: 'S' }),
        categoria: { id: remeras, nombre: 'Ropa › Remeras' },
        marca: expect.objectContaining({ nombre: 'Nike' }),
        sugerida: '5',
      }),
    ]);
    const marca = productos[0].marca!.id;
    expect((await lista(dueno, `?marca=${marca}`)).total).toBe(1);
    expect((await lista()).total).toBe(2);
    await como(dueno).get(`${RUTA}?marca=nike`).expect(400);
  });

  it('exporta la lista como quedó, con las cantidades que se cambiaron', async () => {
    const yerba = await crear('Yerba', [2, 5, 20], { marca: 'Taragüí' });
    const queso = await crear('Queso', [0, 1], { unidadMedida: 'KG' });
    await poner(yerba, norte, [30]);
    await enviar(yerba, 4);
    const hoja = await exportar([
      { productoId: queso, sucursalId: central, comprar: 2.5 },
      {
        productoId: yerba,
        sucursalId: central,
        comprar: 0,
        traer: [{ sucursalId: norte, cantidad: 12 }],
      },
    ]);
    const [titulos, ...filas] = hoja;
    const columna = (titulo: string) =>
      filas.map((fila) => fila[titulos.indexOf(titulo)]);
    expect(columna('Producto')).toEqual(['Queso', 'Yerba']);
    expect(columna('Marca')).toEqual([null, 'Taragüí']);
    expect(columna('Sucursal')).toEqual(['Centro', 'Centro']);
    expect(columna('Comprar')).toEqual([2.5, 0]);
    expect(columna('Unidad')).toEqual(['kg', 'unidad']);
    expect(columna('Traer de otra sucursal')).toEqual([null, '12 de Norte']);
    expect(columna('Stock')).toEqual([0, 2]);
    expect(columna('Máximo')).toEqual([null, 20]);
    expect(columna('Por llegar')).toEqual([null, 4]);

    // Sin nada para traer, la columna no va.
    const [solo] = await exportar([
      { productoId: queso, sucursalId: central, comprar: 1 },
    ]);
    expect(solo).not.toContain('Traer de otra sucursal');
  });

  it('entra una lista completa, con de dónde traer cada producto', async () => {
    const yerba = await crear('Yerba', [2, 5, 20]);
    const renglones = Array.from({ length: 300 }, (_, i) => ({
      productoId: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
      sucursalId: central,
      comprar: 123456.789,
      traer: [{ sucursalId: norte, cantidad: 123456.789 }],
    }));
    // Pasa el tamaño del pedido y la validación: se rechaza porque no existen.
    await como(dueno)
      .post(`${RUTA}/excel`, { productos: renglones })
      .expect(409);
    await como(dueno)
      .post(`${RUTA}/excel`, {
        productos: [
          ...renglones,
          { productoId: yerba, sucursalId: central, comprar: 1 },
        ],
      })
      .expect(400);
  });

  it('al exportar rechaza lo que no es válido o no es suyo', async () => {
    const yerba = await crear('Yerba', [2, 5, 20]);
    const pedir = (datos: object, token = dueno) =>
      como(token).post(`${RUTA}/excel`, {
        productos: [
          { productoId: yerba, sucursalId: central, comprar: 1, ...datos },
        ],
      });
    expect((await pedir({ comprar: 1.5 }).expect(400)).body.message).toContain(
      'Yerba: Este producto se maneja por unidad',
    );
    await pedir({ comprar: -1 }).expect(400);
    await como(dueno).post(`${RUTA}/excel`, { productos: [] }).expect(400);
    // Del Norte no puede ver nada, tampoco como origen.
    const encargado = await conRol('ENCARGADO', [central]);
    await pedir({}, encargado).expect(200);
    await pedir({ sucursalId: norte }, encargado).expect(403);
    await pedir(
      { traer: [{ sucursalId: norte, cantidad: 1 }] },
      encargado,
    ).expect(403);

    const otro = await registrar('otro');
    const suyo = await crearEmpresa(otro, 'Otra');
    await prisma.suscripcion.update({
      where: { negocioId: suyo },
      data: { plan: { connect: { codigo: 'COMPLETO' } } },
    });
    expect((await lista(otro)).total).toBe(0);
    await pedir({}, otro).expect(403);
    const { id: suSucursal } = await prisma.sucursal.findFirstOrThrow({
      where: { negocioId: suyo },
    });
    await pedir({ sucursalId: suSucursal }, otro).expect(409);
  });

  it('no está en el plan Básico, y sin sucursal asignada la lista queda vacía', async () => {
    await crear('Yerba', [0, 5, 10]);
    expect(await lista(await conRol('EMPLEADO'))).toEqual({
      productos: [],
      total: 0,
      cubiertos: 0,
      sinLimites: 0,
    });
    await cambiarPlan('BASICO');
    const res = await como(dueno).get(RUTA).expect(403);
    expect(res.body.codigo).toBe('FUNCION_NO_INCLUIDA');
  });
});
