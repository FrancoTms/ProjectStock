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

describe('Alertas de stock mínimo (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@alertas-stock-e2e.test';
  const SUFIJO = ' alertas-stock-e2e';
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
  const permitirNegativo = () =>
    prisma.negocio.update({
      where: { id: negocioId },
      data: { stockNegativo: 'PERMITIR_CON_AVISO' },
    });
  const pedir = (token: string, metodo: 'get' | 'post' | 'put', url: string) =>
    servidor()[metodo](`/api${url}`).set('Authorization', `Bearer ${token}`);
  const definirMinimo = (
    productoIds: string[],
    minimo: number | null,
    sucursalId = central,
  ) =>
    pedir(dueno, 'put', '/stock/limites')
      .send({ productoIds, sucursalIds: [sucursalId], minimo })
      .expect(204);
  // Con ese mínimo en la sucursal principal.
  const crearConMinimo = async (
    nombre: string,
    minimo: number,
    datos: object = {},
  ) => {
    const { id } = await crear(nombre, datos);
    await definirMinimo([id], minimo);
    return id;
  };
  // Entra (+) o sale (-) stock, como lo haría cualquier módulo.
  const mover = (cantidades: Record<string, number>, sucursalId = central) =>
    prisma.$transaction((tx) =>
      registrarMovimientos(tx, negocioId, {
        tipo: 'AJUSTE',
        sucursalId,
        usuarioId: null,
        movimientos: Object.entries(cantidades).map(
          ([productoId, cantidad]) => ({ productoId, cantidad }),
        ),
      }),
    );
  const alertas = async (token = dueno, query = '') =>
    (await pedir(token, 'get', `/stock/alertas${query}`).expect(200)).body as {
      alertas: {
        producto: { id: string; nombre: string; variante: string | null };
        sucursal: string;
        cantidad: string;
        minimo: string;
        nivel: string;
        desde: string;
      }[];
      total: number;
      pagina: number;
      paginas: number;
    };
  const nombres = async (token = dueno, query = '') =>
    (await alertas(token, query)).alertas.map((a) => a.producto.nombre);
  // Del más viejo al más nuevo.
  const avisos = async (token = dueno) =>
    (await pedir(token, 'get', '/avisos').expect(200)).body.avisos
      .map(
        ({
          titulo,
          mensaje,
          sucursal,
          ruta,
        }: Record<string, string | null>) => ({
          titulo,
          mensaje,
          sucursal,
          ruta,
        }),
      )
      .reverse() as {
      titulo: string;
      mensaje: string;
      sucursal: string;
      ruta: string;
    }[];
  const titulos = async (token = dueno) =>
    (await avisos(token)).map((a) => a.titulo);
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

  it('un movimiento que lo deja en el mínimo o por debajo genera una alerta', async () => {
    const id = await crearConMinimo('Yerba', 5);
    await mover({ [id]: 6 });
    expect((await alertas()).total).toBe(0);
    expect(await avisos()).toEqual([]);

    await mover({ [id]: -1 });
    const { nombre: sucursal } = await prisma.sucursal.findUniqueOrThrow({
      where: { id: central },
    });
    expect(await alertas()).toEqual({
      alertas: [
        {
          producto: {
            id,
            nombre: 'Yerba',
            variante: null,
            sku: expect.any(String),
            unidadMedida: 'UNIDAD',
          },
          sucursal,
          cantidad: '5',
          minimo: '5',
          nivel: 'bajo',
          desde: expect.any(String),
        },
      ],
      total: 1,
      pagina: 1,
      paginas: 1,
    });
    expect(await avisos()).toEqual([
      {
        titulo: 'Yerba llegó al stock mínimo',
        mensaje: 'Stock actual: 5 unidades. Mínimo: 5 unidades.',
        sucursal,
        ruta: '/stock/alertas',
      },
    ]);
  });

  it('no se repite mientras siga activa y, al recuperarse, se resuelve sola', async () => {
    const id = await crearConMinimo('Yerba', 5);
    await mover({ [id]: 4 });
    const [{ desde }] = (await alertas()).alertas;
    await mover({ [id]: -2 });
    await mover({ [id]: 1 });
    expect(await titulos()).toEqual(['Yerba llegó al stock mínimo']);
    expect((await alertas()).alertas).toEqual([
      expect.objectContaining({ cantidad: '3', nivel: 'bajo', desde }),
    ]);

    await mover({ [id]: 3 });
    expect((await alertas()).total).toBe(0);
    expect(await titulos()).toHaveLength(1);

    // Si vuelve a bajar, es otra.
    await mover({ [id]: -1 });
    expect((await alertas()).total).toBe(1);
    expect(await titulos()).toEqual([
      'Yerba llegó al stock mínimo',
      'Yerba llegó al stock mínimo',
    ]);
  });

  it('al llegar a 0 pasa a "sin stock" y se avisa una vez más', async () => {
    const id = await crearConMinimo('Yerba', 5);
    await mover({ [id]: 4 });
    await mover({ [id]: -4 });
    expect((await alertas()).alertas).toEqual([
      expect.objectContaining({ cantidad: '0', nivel: 'sin' }),
    ]);
    // Entra algo, pero no alcanza para resolverla.
    await mover({ [id]: 1 });
    expect((await alertas()).alertas[0].nivel).toBe('critico');
    await mover({ [id]: -1 });
    expect(await titulos()).toEqual([
      'Yerba llegó al stock mínimo',
      'Yerba se quedó sin stock',
    ]);

    // De tener de sobra a nada, es un solo aviso.
    await mover({ [id]: 10 });
    await mover({ [id]: -10 });
    expect((await titulos()).slice(2)).toEqual(['Yerba se quedó sin stock']);
  });

  it('en negativo también es sin stock', async () => {
    await permitirNegativo();
    const id = await crearConMinimo('Queso', 1.5, { unidadMedida: 'KG' });
    await mover({ [id]: -0.5 });
    expect((await alertas()).alertas).toEqual([
      expect.objectContaining({ cantidad: '-0.5', nivel: 'sin' }),
    ]);
    expect((await avisos()).map((a) => a.mensaje)).toEqual([
      'Stock actual: -0,5 kg. Mínimo: 1,5 kg.',
    ]);
  });

  it('sin mínimo definido o inactivo no genera alertas', async () => {
    const { id } = await crear('Yerba');
    await mover({ [id]: 1 });
    await mover({ [id]: -1 });
    const inactivo = await crearConMinimo('Azúcar', 5);
    await prisma.producto.update({
      where: { id: inactivo },
      data: { activo: false },
    });
    await mover({ [inactivo]: 1 });
    expect((await alertas()).total).toBe(0);
    expect(await avisos()).toEqual([]);

    // Al desactivarlo con la alerta activa, deja de verse.
    const conAlerta = await crearConMinimo('Fideos', 5);
    await mover({ [conAlerta]: 1 });
    expect(await nombres()).toEqual(['Fideos']);
    await prisma.producto.update({
      where: { id: conAlerta },
      data: { activo: false },
    });
    expect((await alertas()).total).toBe(0);
  });

  it('cambiar el mínimo resuelve la alerta si ya no corresponde, pero no abre otra', async () => {
    const id = await crearConMinimo('Yerba', 5);
    await mover({ [id]: 4 });
    await definirMinimo([id], 8);
    expect((await alertas()).alertas).toEqual([
      expect.objectContaining({ minimo: '8' }),
    ]);
    await definirMinimo([id], 3);
    expect((await alertas()).total).toBe(0);

    await definirMinimo([id], 5);
    expect((await alertas()).total).toBe(0);
    expect(await titulos()).toHaveLength(1);
    // Recién con el próximo movimiento.
    await mover({ [id]: -1 });
    expect((await alertas()).total).toBe(1);
    expect(await titulos()).toHaveLength(2);

    await definirMinimo([id], null);
    expect((await alertas()).total).toBe(0);
  });

  it('una operación con varios productos manda un solo aviso de cada tipo', async () => {
    const yerba = await crearConMinimo('Yerba', 5);
    const azucar = await crearConMinimo('Azúcar', 5);
    const fideos = await crearConMinimo('Fideos', 5);
    await mover({ [yerba]: 9, [azucar]: 9, [fideos]: 9 });
    await mover({ [yerba]: -5, [azucar]: -6, [fideos]: -9 });
    // Primero lo que se quedó sin stock.
    expect(await nombres()).toEqual(['Fideos', 'Azúcar', 'Yerba']);
    const recibidos = await avisos();
    expect(recibidos).toHaveLength(2);
    expect(recibidos).toContainEqual(
      expect.objectContaining({ titulo: 'Fideos se quedó sin stock' }),
    );
    expect(recibidos).toContainEqual(
      expect.objectContaining({
        titulo: '2 productos llegaron al stock mínimo',
        mensaje:
          'Azúcar: 3 unidades (mínimo 5 unidades); Yerba: 4 unidades (mínimo 5 unidades)',
      }),
    );
  });

  it('si son demasiados, el aviso dice cuántos más hay', async () => {
    const cantidades: Record<string, number> = {};
    for (let i = 10; i < 22; i++) {
      const id = await crearConMinimo(`${i} ${'x'.repeat(147)}`, 5);
      cantidades[id] = 1;
    }
    await mover(cantidades);
    const [{ titulo, mensaje }] = await avisos();
    expect(titulo).toBe('12 productos llegaron al stock mínimo');
    expect(mensaje.length).toBeLessThanOrEqual(500);
    expect(mensaje).toMatch(/ y \d+ más$/);
    const incluidos = mensaje.split('; ').length;
    expect(mensaje).toMatch(new RegExp(` y ${12 - incluidos} más$`));
  });

  it('si la operación se deshace, no quedan ni la alerta ni el aviso', async () => {
    const id = await crearConMinimo('Yerba', 5);
    await mover({ [id]: 6 });
    await expect(mover({ [id]: -7 })).rejects.toThrow(/stock suficiente/);
    await expect(
      prisma.$transaction(async (tx) => {
        await registrarMovimientos(tx, negocioId, {
          tipo: 'AJUSTE',
          sucursalId: central,
          usuarioId: null,
          movimientos: [{ productoId: id, cantidad: -3 }],
        });
        throw new Error('falló');
      }),
    ).rejects.toThrow('falló');
    expect((await alertas()).total).toBe(0);
    expect(await avisos()).toEqual([]);
  });

  it('dos salidas a la vez generan una sola alerta', async () => {
    const id = await crearConMinimo('Yerba', 5);
    await mover({ [id]: 8 });
    await Promise.all([mover({ [id]: -3 }), mover({ [id]: -3 })]);
    expect((await alertas()).alertas).toEqual([
      expect.objectContaining({ cantidad: '2' }),
    ]);
    expect(await titulos()).toEqual(['Yerba llegó al stock mínimo']);
  });

  it('también la generan la carga inicial y el ajuste, y le llega a quien lo hizo', async () => {
    const id = await crearConMinimo('Yerba', 5);
    await pedir(dueno, 'post', '/stock/carga-inicial')
      .send({
        sucursalId: central,
        productos: [{ productoId: id, cantidad: 5 }],
      })
      .expect(204);
    await pedir(dueno, 'post', '/stock/ajustes')
      .send({
        sucursalId: central,
        productoId: id,
        operacion: 'FIJAR',
        cantidad: 0,
        motivo: 'OTRO',
        stockActual: 5,
      })
      .expect(200);
    expect(await titulos()).toEqual([
      'Yerba llegó al stock mínimo',
      'Yerba se quedó sin stock',
    ]);
  });

  it('es de cada sucursal y la recibe solo quien trabaja en ella y puede ver el stock', async () => {
    const norte = await crearSucursal('Norte');
    const id = await crearConMinimo('Yerba', 5);
    await definirMinimo([id], 2, norte);
    const encargado = await conRol('ENCARGADO', [norte]);
    const empleado = await conRol('EMPLEADO', [central]);
    const sinPermiso = await conRol('ADMINISTRADOR');
    const { id: rolId } = await prisma.rol.findFirstOrThrow({
      where: { negocioId, clave: 'ADMINISTRADOR' },
    });
    await prisma.rolPermiso.deleteMany({
      where: { rolId, permiso: { codigo: 'stock.ver' } },
    });

    await mover({ [id]: 4 });
    await mover({ [id]: 1 }, norte);
    expect((await alertas()).alertas.map((a) => a.sucursal)).toContain('Norte');
    expect((await alertas()).total).toBe(2);
    expect((await avisos()).map((a) => a.sucursal)).toHaveLength(2);
    for (const [token, minimo] of [
      [encargado, '2'],
      [empleado, '5'],
    ]) {
      expect((await alertas(token)).alertas.map((a) => a.minimo)).toEqual([
        minimo,
      ]);
      expect(await avisos(token)).toHaveLength(1);
    }
    expect(await avisos(sinPermiso)).toEqual([]);
    await pedir(sinPermiso, 'get', '/stock/alertas').expect(403);

    // La elegida en la barra superior.
    await prisma.usuario.update({
      where: { email: `dueno${DOMINIO}` },
      data: { sucursalActivaId: norte },
    });
    expect((await alertas()).alertas.map((a) => a.sucursal)).toEqual(['Norte']);
  });

  it('se busca, se filtra por categoría y se pagina; una variante lleva a su producto', async () => {
    const res = await pedir(dueno, 'post', '/categorias')
      .send({ nombre: 'Almacén' })
      .expect(201);
    const categoria = res.body.id as string;
    const yerba = await crearConMinimo('Yerba', 5, { categoriaId: categoria });
    const remera = await crear('Remera', {
      variantes: {
        atributos: ['Talle'],
        combinaciones: [{ valores: ['M'] }, { valores: ['L'] }],
      },
    });
    const { id: talleM } = await prisma.producto.findFirstOrThrow({
      where: { productoPadreId: remera.id, variante: 'M' },
    });
    await definirMinimo([talleM], 5);
    await mover({ [yerba]: 1, [talleM]: 1 });
    expect((await alertas()).total).toBe(2);
    expect(await nombres(dueno, `?categoria=${categoria}`)).toEqual(['Yerba']);
    expect(
      (await alertas(dueno, '?buscar=remera')).alertas[0].producto,
    ).toMatchObject({ id: remera.id, nombre: 'Remera', variante: 'M' });
    expect(await nombres(dueno, '?buscar=nada')).toEqual([]);
    // Más allá de la última, muestra la última.
    expect(await alertas(dueno, '?pagina=9')).toMatchObject({
      total: 2,
      pagina: 1,
      paginas: 1,
    });
    await pedir(dueno, 'get', '/stock/alertas?pagina=0').expect(400);
  });

  it('cada empresa ve solo las suyas', async () => {
    const id = await crearConMinimo('Yerba', 5);
    await mover({ [id]: 1 });
    const otro = await registrar('otro');
    await crearEmpresa(otro, 'Otra');
    expect((await alertas(otro)).total).toBe(0);
    expect(await avisos(otro)).toEqual([]);
    await servidor().get('/api/stock/alertas').expect(401);
  });
});
