import { randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { crearExcel } from './../src/archivos/excel.js';
import type { ClaveRol } from './../src/permisos/catalogo.js';
import { cargarPlanes } from './../src/planes/cargar-planes.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { borrarEmpresas } from './borrar-empresas.js';
import { borrarUsuarios } from './borrar-usuarios.js';
import { verificarCorreo } from './verificar-correo.js';

// Lo que recibió crearExcel() en la última exportación.
type Llamada = {
  zonaHoraria: string;
  titulos: string[];
  filas: unknown[][];
};
const llamadas = vi.hoisted(() => [] as unknown[]);
vi.mock('./../src/archivos/excel.js', async (original) => {
  const real = await original<{ crearExcel: typeof crearExcel }>();
  return {
    ...real,
    crearExcel: (...args: Parameters<typeof crearExcel<unknown>>) => {
      const [, zonaHoraria, columnas, filas] = args;
      llamadas.push({
        zonaHoraria,
        titulos: columnas.map((c) => c.titulo),
        filas: filas.map((fila) => columnas.map((c) => c.valor(fila))),
      });
      return real.crearExcel(...args);
    },
  };
});

describe('Historial de movimientos (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@historial-stock-e2e.test';
  const SUFIJO = ' historial-stock-e2e';
  const password = 'Segura123';

  let dueno: string;
  let negocioId: string;
  let central: string;

  type Movimiento = {
    id: string;
    producto: { id: string; nombre: string; variante: string | null };
    [campo: string]: unknown;
  };

  const servidor = () => request(app.getHttpServer());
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
  const conRol = async (clave: ClaveRol, datos: object = {}) => {
    const token = await registrar(clave.toLowerCase());
    const rol = await prisma.rol.findFirstOrThrow({
      where: { negocioId, clave },
    });
    const { id } = await prisma.usuario.update({
      where: { email: `${clave.toLowerCase()}${DOMINIO}` },
      data: { negocioId, rolId: rol.id, ...datos },
    });
    return { token, id };
  };
  const enviar = (ruta: string, datos: object, token = dueno) =>
    servidor()
      .post(`/api${ruta}`)
      .set('Authorization', `Bearer ${token}`)
      .send(datos);
  const ver = (ruta: string, filtros: object = {}, token = dueno) =>
    servidor()
      .get(`/api/stock/movimientos${ruta}`)
      .query(filtros)
      .set('Authorization', `Bearer ${token}`);
  const historial = async (filtros: object = {}, token = dueno) =>
    (await ver('', filtros, token).expect(200)).body as {
      movimientos: Movimiento[];
      total: number;
      pagina: number;
      paginas: number;
      producto: object | null;
    };
  // Qué productos aparecen, sin repetir y en orden alfabético.
  const nombres = async (filtros: object, token = dueno) =>
    [
      ...new Set(
        (await historial(filtros, token)).movimientos.map((m) =>
          [m.producto.nombre, m.producto.variante].filter(Boolean).join(' '),
        ),
      ),
    ].sort();
  const alta = async (datos: object = {}) =>
    (
      await enviar('/productos', {
        nombre: 'Yerba',
        unidadMedida: 'UNIDAD',
        precioVenta: 100,
        ...datos,
      }).expect(201)
    ).body as { id: string; sku: string; variantes: { id: string }[] };
  const sumar = (
    productoId: string,
    cantidad: number,
    {
      token = dueno,
      sucursalId = central,
      ...datos
    }: {
      token?: string;
      sucursalId?: string;
      stockActual?: number;
      motivo?: string;
      observacion?: string;
    } = {},
  ) =>
    enviar(
      '/stock/ajustes',
      {
        sucursalId,
        productoId,
        operacion: 'SUMAR',
        cantidad,
        stockActual: 0,
        motivo: 'OTRO',
        ...datos,
      },
      token,
    ).expect(200);
  const crearSucursal = async (nombre: string) =>
    (await enviar('/sucursales', { nombre }).expect(201)).body.id as string;
  // Directo en la base, para elegir la fecha.
  const enFecha = (productoId: string, fechas: string[]) =>
    prisma.movimientoStock.createMany({
      data: fechas.map((fecha) => ({
        negocioId,
        productoId,
        sucursalId: central,
        autor: 'StockAI',
        tipo: 'AJUSTE' as const,
        cantidad: 1,
        stockResultante: 1,
        creadoEn: new Date(fecha),
      })),
    });
  const exportar = async (filtros: object = {}, token = dueno) => {
    llamadas.length = 0;
    const res = await ver('/excel', filtros, token)
      .buffer()
      .parse((respuesta, listo) => {
        const partes: Buffer[] = [];
        respuesta.on('data', (parte: Buffer) => partes.push(parte));
        respuesta.on('end', () => listo(null, Buffer.concat(partes)));
      })
      .expect(200);
    return { res, ...(llamadas[0] as Llamada) };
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
    central = (
      await prisma.sucursal.findFirstOrThrow({
        where: { negocioId, esPrincipal: true },
      })
    ).id;
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  it('muestra cada movimiento con todos sus datos, primero el último', async () => {
    const { id, sku } = await alta();
    await enviar('/stock/carga-inicial', {
      sucursalId: central,
      productos: [{ productoId: id, cantidad: 10 }],
    }).expect(204);
    await enviar('/stock/ajustes', {
      sucursalId: central,
      productoId: id,
      operacion: 'RESTAR',
      cantidad: 3,
      stockActual: 10,
      motivo: 'ERROR_DE_CARGA',
      observacion: 'Conté de nuevo',
    }).expect(200);
    const { nombre } = await prisma.sucursal.findUniqueOrThrow({
      where: { id: central },
    });
    const producto = {
      id,
      nombre: 'Yerba',
      variante: null,
      sku,
      unidadMedida: 'UNIDAD',
    };
    expect(await historial()).toEqual({
      movimientos: [
        {
          id: expect.any(String),
          creadoEn: expect.stringMatching(/Z$/),
          tipo: 'AJUSTE',
          cantidad: '-3',
          stockResultante: '7',
          bultos: null,
          presentacion: null,
          motivo: 'ERROR_DE_CARGA',
          observacion: 'Conté de nuevo',
          lotes: [],
          transferenciaId: null,
          recuentoId: null,
          anula: null,
          anulacion: null,
          sePuedeAnular: true,
          autor: 'dueno',
          sucursal: nombre,
          producto,
        },
        expect.objectContaining({
          tipo: 'CARGA_INICIAL',
          cantidad: '10',
          stockResultante: '10',
          bultos: null,
          presentacion: null,
          motivo: null,
          producto,
        }),
      ],
      total: 2,
      pagina: 1,
      paginas: 1,
      producto: null,
    });
  });

  it('busca por nombre, SKU y código de barras, también en las variantes', async () => {
    const yerba = await alta({ sku: 'YER-1', codigosBarras: ['INT-1'] });
    const remera = await alta({
      nombre: 'Remera',
      sku: 'REM',
      variantes: {
        atributos: ['Color'],
        combinaciones: [{ valores: ['Rojo'] }, { valores: ['Azul'] }],
      },
    });
    await sumar(yerba.id, 1);
    for (const { id } of remera.variantes) await sumar(id, 1);
    expect(await nombres({ buscar: 'yer' })).toEqual(['Yerba']);
    expect(await nombres({ buscar: 'INT-1' })).toEqual(['Yerba']);
    expect(await nombres({ buscar: 'remera rojo' })).toEqual(['Remera Rojo']);
    expect(await nombres({ buscar: 'REM' })).toHaveLength(2);
    expect(await nombres({ buscar: '%' })).toEqual([]);

    // Un producto con variantes trae los de todas, y abre el que las agrupa.
    const { movimientos, producto } = await historial({ producto: remera.id });
    expect(producto).toEqual({
      id: remera.id,
      nombre: 'Remera',
      variante: null,
    });
    expect(movimientos).toHaveLength(2);
    expect(movimientos[0].producto.id).toBe(remera.id);
    expect(await nombres({ producto: remera.variantes[0].id })).toEqual([
      'Remera Rojo',
    ]);
  });

  it('muestra también los de un producto inactivo', async () => {
    const { id } = await alta();
    await sumar(id, 1);
    await prisma.producto.update({ where: { id }, data: { activo: false } });
    expect(await nombres({})).toEqual(['Yerba']);
  });

  it('filtra por tipo y por usuario', async () => {
    const yerba = await alta();
    const azucar = await alta({ nombre: 'Azúcar' });
    await enviar('/stock/carga-inicial', {
      sucursalId: central,
      productos: [{ productoId: yerba.id, cantidad: 10 }],
    }).expect(204);
    const admin = await conRol('ADMINISTRADOR');
    await sumar(azucar.id, 1, { token: admin.token });

    expect(await nombres({ tipo: 'CARGA_INICIAL' })).toEqual(['Yerba']);
    expect(await nombres({ tipo: 'AJUSTE' })).toEqual(['Azúcar']);
    expect(await nombres({ usuario: admin.id })).toEqual(['Azúcar']);
    // Vacío es lo mismo que no filtrar.
    expect(await nombres({ tipo: '', usuario: '', desde: '' })).toHaveLength(2);
    expect((await ver('/usuarios').expect(200)).body).toEqual([
      { id: admin.id, nombre: 'administrador' },
      { id: expect.any(String), nombre: 'dueno' },
    ]);
  });

  it('los días son completos y en la zona horaria de la empresa', async () => {
    const { id } = await alta();
    // En Argentina (UTC-3): 9/3 a las 23:59, 10/3 a las 00:00 y a las 23:59, y 11/3.
    await enFecha(id, [
      '2026-03-10T02:59:59.999Z',
      '2026-03-10T03:00:00.000Z',
      '2026-03-11T02:59:59.999Z',
      '2026-03-11T03:00:00.000Z',
    ]);
    const fechas = async (filtros: object) =>
      (await historial(filtros)).movimientos.map((m) => m.creadoEn);
    expect(await fechas({ desde: '2026-03-10', hasta: '2026-03-10' })).toEqual([
      '2026-03-11T02:59:59.999Z',
      '2026-03-10T03:00:00.000Z',
    ]);
    expect(await fechas({ desde: '2026-03-11' })).toEqual([
      '2026-03-11T03:00:00.000Z',
    ]);
    expect(await fechas({ hasta: '2026-03-09' })).toEqual([
      '2026-03-10T02:59:59.999Z',
    ]);
  });

  it('va de a páginas; si se pide una de más, muestra la última', async () => {
    const { id } = await alta();
    await enFecha(
      id,
      Array.from({ length: 21 }, () => '2026-03-10T12:00:00.000Z'),
    );
    const primera = await historial();
    const segunda = await historial({ pagina: 9 });
    expect(primera).toMatchObject({ total: 21, pagina: 1, paginas: 2 });
    expect(segunda).toMatchObject({ total: 21, pagina: 2, paginas: 2 });
    // Con la misma fecha tampoco se repite ni falta ninguno.
    const ids = [...primera.movimientos, ...segunda.movimientos].map(
      (m) => m.id,
    );
    expect(new Set(ids).size).toBe(21);
  });

  it('muestra la sucursal elegida arriba o, con todas, la que se filtre', async () => {
    const yerba = await alta();
    const azucar = await alta({ nombre: 'Azúcar' });
    const anexo = await crearSucursal('Anexo');
    await sumar(yerba.id, 1);
    await sumar(azucar.id, 1, { sucursalId: anexo });
    expect(await nombres({})).toHaveLength(2);
    expect(await nombres({ sucursal: anexo })).toEqual(['Azúcar']);
    await prisma.usuario.update({
      where: { email: `dueno${DOMINIO}` },
      data: { sucursalActivaId: anexo },
    });
    expect(await nombres({})).toEqual(['Azúcar']);
  });

  it('cada uno ve solo los de sus sucursales', async () => {
    const { id } = await alta();
    const anexo = await crearSucursal('Anexo');
    await sumar(id, 1);
    const encargado = await conRol('ENCARGADO');
    // Todavía sin ninguna asignada.
    expect((await historial({}, encargado.token)).total).toBe(0);
    await prisma.usuarioSucursal.create({
      data: { usuarioId: encargado.id, sucursalId: anexo, negocioId },
    });
    expect((await historial({}, encargado.token)).total).toBe(0);
    await ver('', { sucursal: central }, encargado.token).expect(403);
    await ver('/excel', { sucursal: central }, encargado.token).expect(403);
    expect((await ver('/usuarios', {}, encargado.token)).body).toEqual([]);
    expect((await exportar({}, encargado.token)).filas).toEqual([]);

    await sumar(id, 1, { sucursalId: anexo, token: encargado.token });
    expect((await historial({}, encargado.token)).total).toBe(1);
    expect((await ver('/usuarios', {}, encargado.token)).body).toEqual([
      { id: encargado.id, nombre: 'encargado' },
    ]);
  });

  it('la cuenta compartida figura como "Empleado"', async () => {
    const { id } = await alta();
    const { token, id: usuario } = await conRol('ENCARGADO', {
      esCompartida: true,
    });
    await prisma.usuarioSucursal.create({
      data: { usuarioId: usuario, sucursalId: central, negocioId },
    });
    await sumar(id, 1, { token });
    const { movimientos } = await historial({ usuario });
    expect(movimientos).toMatchObject([{ autor: 'Empleado' }]);
    expect((await ver('/usuarios')).body).toEqual([
      { id: usuario, nombre: 'Empleado' },
    ]);
    expect((await exportar()).filas[0].at(-1)).toBe('Empleado');
  });

  it('exporta los que coinciden con los filtros, no solo una página', async () => {
    const yerba = await alta({ nombre: '=1+1', sku: 'YER' });
    const queso = await alta({ nombre: 'Queso', unidadMedida: 'KG' });
    await enFecha(
      yerba.id,
      Array.from({ length: 25 }, () => '2026-03-10T12:30:00.000Z'),
    );
    await sumar(queso.id, 1.5, { observacion: 'Pesado de nuevo' });

    const todos = await exportar();
    expect(todos.filas).toHaveLength(26);
    expect(todos.res.headers['content-type']).toContain('spreadsheetml');
    expect(todos.res.headers['content-disposition']).toContain(
      'movimientos.xlsx',
    );
    // Un .xlsx es un zip.
    expect((todos.res.body as Buffer).subarray(0, 2).toString()).toBe('PK');
    expect(todos.titulos).toEqual([
      'Fecha',
      'Producto',
      'SKU',
      'Sucursal',
      'Tipo',
      'Cantidad',
      'Stock resultante',
      'Unidad',
      'Bultos',
      'Lotes',
      'Motivo',
      'Observación',
      'Anulación',
      'Usuario',
    ]);
    const { filas } = await exportar({ buscar: 'queso' });
    expect(filas).toEqual([
      [
        expect.any(Date),
        'Queso',
        'P-00001',
        expect.any(String),
        'Ajuste',
        1.5,
        1.5,
        'kg',
        null,
        null,
        'Otro',
        'Pesado de nuevo',
        null,
        'dueno',
      ],
    ]);
    expect((await exportar({ hasta: '2026-03-10' })).filas).toHaveLength(25);
  });

  it('el Excel muestra qué se anuló y con qué movimiento', async () => {
    const { id } = await alta();
    await sumar(id, 1);
    const [{ id: ajuste }] = (await historial()).movimientos;
    await enviar(`/stock/movimientos/${ajuste}/anulacion`, {
      motivo: 'Error',
    }).expect(200);
    const { titulos, filas } = await exportar();
    const columna = titulos.indexOf('Anulación');
    const fecha = String.raw`\d+/\d+/\d+, \d+:\d+`;
    expect(filas.map((fila) => fila[columna])).toEqual([
      expect.stringMatching(`^Anula: ajuste del ${fecha}$`),
      expect.stringMatching(`^Anulado el ${fecha}$`),
    ]);
  });

  it('si son demasiados para exportar, pide acotar las fechas', async () => {
    const { id } = await alta();
    await enFecha(
      id,
      Array.from({ length: 20_001 }, (_, i) =>
        i ? '2026-03-10T12:00:00.000Z' : '2026-03-12T12:00:00.000Z',
      ),
    );
    const { body } = await ver('/excel').expect(400);
    expect(body.message).toContain('20.000');
    expect((await exportar({ desde: '2026-03-12' })).filas).toHaveLength(1);
  }, 20_000);

  it('sin permiso, sin sesión o de otra empresa, no se ve', async () => {
    const { id } = await alta();
    await sumar(id, 1);
    // Por defecto, el empleado consulta el stock.
    const empleado = await conRol('EMPLEADO');
    await ver('', {}, empleado.token).expect(200);
    await prisma.rolPermiso.deleteMany({
      where: { rol: { negocioId, clave: 'EMPLEADO' } },
    });
    for (const ruta of ['', '/usuarios', '/excel']) {
      await ver(ruta, {}, empleado.token).expect(403);
      await servidor().get(`/api/stock/movimientos${ruta}`).expect(401);
    }

    const otro = await registrar('otro');
    await crearEmpresa(otro, 'Otra');
    expect((await historial({}, otro)).total).toBe(0);
    expect((await ver('/usuarios', {}, otro)).body).toEqual([]);
    await ver('', { producto: id }, otro).expect(404);
    await ver('', { sucursal: central }, otro).expect(403);
  });

  it('rechaza filtros que no son válidos', async () => {
    for (const filtro of [
      { tipo: 'VENTA' },
      { usuario: 'x' },
      { sucursal: 'x' },
      { producto: 'x' },
      { desde: '2026-02-30' },
      { hasta: '10/03/2026' },
      { pagina: 0 },
      { buscar: 'x'.repeat(101) },
    ]) {
      await ver('', filtro).expect(400);
      await ver('/excel', filtro).expect(400);
    }
    await ver('', { producto: randomUUID() }).expect(404);
  });

  it('no hay forma de editarlos ni de eliminarlos', async () => {
    const { id } = await alta();
    await sumar(id, 1);
    const [{ id: movimiento }] = (await historial()).movimientos;
    for (const metodo of ['put', 'patch', 'delete', 'post'] as const) {
      for (const ruta of ['', `/${movimiento}`]) {
        await servidor()
          [metodo](`/api/stock/movimientos${ruta}`)
          .set('Authorization', `Bearer ${dueno}`)
          .send({ cantidad: 5 })
          .expect(404);
      }
    }
    expect((await historial()).total).toBe(1);
  });
});
