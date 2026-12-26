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

describe('Ajuste manual de stock (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@ajuste-stock-e2e.test';
  const SUFIJO = ' ajuste-stock-e2e';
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
  // Sobre el stock que hay, salvo que se indique otro.
  const ajustar = async (
    productoId: string,
    operacion: string,
    cantidad: unknown,
    {
      token = dueno,
      ...datos
    }: { token?: string; [campo: string]: unknown } = {},
  ) => {
    const stock = await prisma.stock.findFirst({
      where: {
        productoId,
        sucursalId: (datos.sucursalId as string) ?? central,
      },
    });
    return servidor()
      .post('/api/stock/ajustes')
      .set('Authorization', `Bearer ${token}`)
      .send({
        sucursalId: central,
        productoId,
        operacion,
        cantidad,
        motivo: 'OTRO',
        stockActual: Number(stock?.cantidad ?? 0),
        ...datos,
      });
  };
  const permitirNegativo = () =>
    prisma.negocio.update({
      where: { id: negocioId },
      data: { stockNegativo: 'PERMITIR_CON_AVISO' },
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
        orderBy: { creadoEn: 'asc' },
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

  it('suma, resta o fija la cantidad, y deja un movimiento por ajuste', async () => {
    const { id } = await crear('Yerba');
    const pasos: [string, number, string, number, number][] = [
      ['SUMAR', 10, 'ERROR_DE_CARGA', 10, 10],
      ['RESTAR', 3, 'DEVOLUCION', -3, 7],
      ['FIJAR', 12, 'DIFERENCIA_DE_RECUENTO', 5, 12],
      ['FIJAR', 0, 'OTRO', -12, 0],
    ];
    for (const [operacion, cantidad, motivo, , queda] of pasos) {
      const res = await ajustar(id, operacion, cantidad, { motivo });
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ stock: String(queda), enNegativo: false });
      expect(await stockDe(id)).toBe(queda);
    }
    const { id: usuarioId } = await prisma.usuario.findUniqueOrThrow({
      where: { email: `dueno${DOMINIO}` },
    });
    expect(await movimientos()).toEqual(
      pasos.map(([, , motivo, cantidad, stockResultante]) =>
        expect.objectContaining({
          tipo: 'AJUSTE',
          productoId: id,
          sucursalId: central,
          usuarioId,
          autor: 'dueno',
          motivo,
          observacion: null,
          cantidad,
          stockResultante,
          creadoEn: expect.any(Date),
        }),
      ),
    );
  });

  it('acepta decimales según la unidad, sin errores de redondeo', async () => {
    const queso = await crear('Queso', { unidadMedida: 'KG' });
    await ajustar(queso.id, 'SUMAR', 0.1);
    await ajustar(queso.id, 'SUMAR', 0.2);
    expect(await stockDe(queso.id)).toBe(0.3);
    const yerba = await crear('Yerba');
    const res = await ajustar(yerba.id, 'SUMAR', 1.5);
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/entera$/);
  });

  it('guarda la observación y queda en el registro de actividad', async () => {
    const { id } = await crear('Yerba');
    await ajustar(id, 'SUMAR', 5);
    await ajustar(id, 'RESTAR', 2, {
      motivo: 'DEVOLUCION',
      observacion: '  Volvieron al proveedor ',
    });
    expect((await movimientos())[1].observacion).toBe('Volvieron al proveedor');
    const { nombre: sucursal } = await prisma.sucursal.findUniqueOrThrow({
      where: { id: central },
    });
    const registros = await prisma.auditoria.findMany({
      where: { negocioId, accion: 'stock.ajustar' },
      orderBy: { creadoEn: 'asc' },
    });
    expect(registros).toHaveLength(2);
    expect(registros[1]).toMatchObject({ entidad: 'Yerba', entidadId: id });
    expect(registros[1].cambios).toEqual([
      { campo: 'sucursales', antes: null, despues: [sucursal] },
      { campo: 'stock', antes: 5, despues: 3 },
      { campo: 'motivo', antes: null, despues: 'DEVOLUCION' },
      {
        campo: 'observacion',
        antes: null,
        despues: 'Volvieron al proveedor',
      },
    ]);
  });

  it('si el stock cambió desde que se confirmó, no ajusta y dice cuánto hay', async () => {
    const { id } = await crear('Yerba');
    await ajustar(id, 'SUMAR', 10);
    const res = await ajustar(id, 'FIJAR', 4, { stockActual: 6 });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      codigo: 'STOCK_CAMBIO',
      stockActual: '10',
    });
    expect(await stockDe(id)).toBe(10);
    expect(await movimientos()).toHaveLength(1);
  });

  it('a la vez, vale uno solo y los demás tienen que volver a confirmar', async () => {
    const { id } = await crear('Yerba');
    const respuestas = await Promise.all(
      [1, 2, 3, 4].map((n) => ajustar(id, 'SUMAR', n, { stockActual: 0 })),
    );
    expect(respuestas.map((r) => r.status).sort()).toEqual([
      200, 409, 409, 409,
    ]);
    const [unico, ...resto] = await movimientos();
    expect(resto).toEqual([]);
    expect(await stockDe(id)).toBe(unico.cantidad);
  });

  it('una variante se ajusta; el producto que las agrupa y el inactivo, no', async () => {
    const remera = await crear('Remera', {
      variantes: {
        atributos: ['Talle'],
        combinaciones: [{ valores: ['M'] }, { valores: ['L'] }],
      },
    });
    const [m, l] = remera.variantes;
    expect((await ajustar(m.id, 'SUMAR', 3)).status).toBe(200);
    expect([await stockDe(m.id), await stockDe(l.id)]).toEqual([3, 0]);
    expect((await ajustar(remera.id, 'SUMAR', 1)).status).toBe(404);
    await prisma.producto.update({
      where: { id: l.id },
      data: { activo: false },
    });
    expect((await ajustar(l.id, 'SUMAR', 1)).status).toBe(404);
  });

  it('solo en las sucursales donde trabaja y con permiso', async () => {
    const { id } = await crear('Yerba');
    const norte = await crearSucursal('Norte');
    const encargado = await conRol('ENCARGADO', [norte]);
    const enNorte = { sucursalId: norte, token: encargado };
    expect((await ajustar(id, 'SUMAR', 2, enNorte)).status).toBe(200);
    const ajena = await ajustar(id, 'SUMAR', 2, { token: encargado });
    expect(ajena.status).toBe(403);
    expect(ajena.body.codigo).toBe('SIN_ACCESO_SUCURSAL');
    const empleado = await conRol('EMPLEADO', [central]);
    const sinPermiso = await ajustar(id, 'SUMAR', 2, { token: empleado });
    expect(sinPermiso.status).toBe(403);
    expect(sinPermiso.body.permiso).toBe('stock.ajustar');
    expect([await stockDe(id), await stockDe(id, norte)]).toEqual([0, 2]);

    await prisma.sucursal.update({
      where: { id: norte },
      data: { soloConsulta: true },
    });
    const fuera = await ajustar(id, 'SUMAR', 2, { sucursalId: norte });
    expect(fuera.body.codigo).toBe('SUCURSAL_SOLO_CONSULTA');
  });

  it('no toca los productos de otra empresa', async () => {
    const { id } = await crear('Yerba');
    const otro = await registrar('otro');
    const ajeno = await crearEmpresa(otro, 'Kiosco');
    const { id: suya } = await prisma.sucursal.findFirstOrThrow({
      where: { negocioId: ajeno },
    });
    const enLaSuya = { token: otro, sucursalId: suya };
    expect((await ajustar(id, 'SUMAR', 2, enLaSuya)).status).toBe(404);
    expect((await ajustar(id, 'SUMAR', 2, { token: otro })).status).toBe(403);
    expect(await stockDe(id)).toBe(0);
  });

  it.each([
    ['SUMAR', -1, {}, 'desde 0'],
    ['SUMAR', '5', {}, 'desde 0'],
    ['SUMAR', 1.2345, {}, 'hasta 3 decimales'],
    ['SUMAR', 1e9, {}, 'demasiado alta'],
    ['SUMAR', 0, {}, 'mayor que 0'],
    ['RESTAR', 0, {}, 'mayor que 0'],
    ['FIJAR', 5, {}, 'ya es esa cantidad'],
    ['SUMAR', 999_999_999, {}, 'demasiado alto'],
    ['BORRAR', 1, {}, 'Elegí si sumás'],
    ['SUMAR', 1, { motivo: undefined }, 'Elegí el motivo'],
    ['SUMAR', 1, { motivo: 'ROBO' }, 'Elegí el motivo'],
    ['SUMAR', 1, { stockActual: undefined }, 'Falta el stock actual'],
    ['SUMAR', 1, { observacion: 'x'.repeat(301) }, 'hasta 300 caracteres'],
  ] as [string, unknown, Record<string, unknown>, string][])(
    'rechaza %s %j %j',
    async (operacion, cantidad, datos, mensaje) => {
      const { id } = await crear('Yerba');
      await ajustar(id, 'SUMAR', 5);
      const res = await ajustar(id, operacion, cantidad, datos);
      expect(res.status).toBe(400);
      expect([res.body.message].flat().join()).toContain(mensaje);
      expect(await stockDe(id)).toBe(5);
    },
  );

  // HU-02-20
  describe('de varios productos a la vez', () => {
    const ajustarVarios = (
      operacion: string,
      productos: [string, number, number][],
      datos: object = {},
      token = dueno,
    ) =>
      servidor()
        .post('/api/stock/ajustes/varios')
        .set('Authorization', `Bearer ${token}`)
        .send({
          sucursalId: central,
          operacion,
          motivo: 'DIFERENCIA_DE_RECUENTO',
          productos: productos.map(([productoId, cantidad, stockActual]) => ({
            productoId,
            cantidad,
            stockActual,
          })),
          ...datos,
        });

    it('ajusta cada uno con su cantidad y deja un solo registro', async () => {
      const yerba = await crear('Yerba');
      const queso = await crear('Queso', { unidadMedida: 'KG' });
      await ajustar(yerba.id, 'SUMAR', 10);
      const res = await ajustarVarios('FIJAR', [
        [yerba.id, 8, 10],
        [queso.id, 1.5, 0],
      ]);
      expect(res.status).toBe(200);
      expect(res.body).toEqual([
        { productoId: yerba.id, stock: '8', enNegativo: false },
        { productoId: queso.id, stock: '1.5', enNegativo: false },
      ]);
      expect([await stockDe(yerba.id), await stockDe(queso.id)]).toEqual([
        8, 1.5,
      ]);
      const nuevos = (await movimientos()).filter(
        (m) => m.motivo === 'DIFERENCIA_DE_RECUENTO',
      );
      expect(
        nuevos.map((m) => [m.productoId, m.cantidad, m.stockResultante]),
      ).toEqual(
        expect.arrayContaining([
          [yerba.id, -2, 8],
          [queso.id, 1.5, 1.5],
        ]),
      );
      expect(nuevos).toHaveLength(2);
      const registro = await prisma.auditoria.findFirstOrThrow({
        where: { negocioId, entidad: '2 productos' },
      });
      expect(registro.accion).toBe('stock.ajustar');
      expect(registro.cambios).toContainEqual({
        campo: 'productos',
        antes: null,
        despues: ['Queso: 0 → 1,5', 'Yerba: 10 → 8'],
      });
    });

    it('si uno cambió mientras tanto no ajusta ninguno, y dice cuál', async () => {
      const yerba = await crear('Yerba');
      const te = await crear('Té');
      await ajustar(te.id, 'SUMAR', 4);
      const res = await ajustarVarios('SUMAR', [
        [yerba.id, 1, 0],
        [te.id, 1, 0],
      ]);
      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({
        codigo: 'STOCK_CAMBIO',
        cambiados: [{ productoId: te.id, stockActual: '4' }],
        message: expect.stringContaining('Té (ahora hay 4)'),
      });
      expect([await stockDe(yerba.id), await stockDe(te.id)]).toEqual([0, 4]);
    });

    it('si a uno no le alcanza, no se mueve ninguno', async () => {
      const yerba = await crear('Yerba');
      const te = await crear('Té');
      await ajustar(yerba.id, 'SUMAR', 5);
      const lineas: [string, number, number][] = [
        [yerba.id, 1, 5],
        [te.id, 1, 0],
      ];
      const res = await ajustarVarios('RESTAR', lineas);
      expect(res.status).toBe(409);
      expect(res.body.faltantes).toEqual([
        { productoId: te.id, disponible: '0' },
      ]);
      expect(await stockDe(yerba.id)).toBe(5);
      await permitirNegativo();
      const conAviso = await ajustarVarios('RESTAR', lineas);
      expect(
        (conAviso.body as { enNegativo: boolean }[]).map((p) => p.enNegativo),
      ).toEqual([false, true]);
    });

    it('rechaza lo que no es válido, con el nombre del producto', async () => {
      const yerba = await crear('Yerba');
      const te = await crear('Té');
      const mensaje = async (
        operacion: string,
        lineas: [string, number, number][],
      ) => {
        const res = await ajustarVarios(operacion, lineas);
        expect(res.status).toBe(400);
        return [res.body.message].flat().join();
      };
      const bien: [string, number, number] = [yerba.id, 1, 0];
      expect(await mensaje('SUMAR', [])).toContain('al menos un producto');
      expect(await mensaje('SUMAR', [bien, bien])).toContain('repetido');
      expect(await mensaje('SUMAR', [bien, [te.id, 1.5, 0]])).toMatch(
        /^Té: .*entera$/,
      );
      expect(await mensaje('SUMAR', [bien, [te.id, 0, 0]])).toMatch(/^Té: /);
      expect(await stockDe(yerba.id)).toBe(0);
    });

    it('solo con permiso y en las sucursales donde trabaja', async () => {
      const { id } = await crear('Yerba');
      const norte = await crearSucursal('Norte');
      const encargado = await conRol('ENCARGADO', [norte]);
      const empleado = await conRol('EMPLEADO', [central]);
      const linea: [string, number, number][] = [[id, 1, 0]];
      const ajena = await ajustarVarios('SUMAR', linea, {}, encargado);
      expect(ajena.body.codigo).toBe('SIN_ACCESO_SUCURSAL');
      const sinPermiso = await ajustarVarios('SUMAR', linea, {}, empleado);
      expect(sinPermiso.body.permiso).toBe('stock.ajustar');
      expect(await stockDe(id)).toBe(0);
    });
  });

  // Lo que se escanea para ajustar (HU-02-20).
  describe('producto por código', () => {
    const escanear = (codigo: string, token = dueno, sucursalId = central) =>
      servidor()
        .get('/api/stock/por-codigo')
        .query({ codigo, sucursalId })
        .set('Authorization', `Bearer ${token}`);

    it('trae el producto o la variante con lo que hay en la sucursal', async () => {
      const yerba = await crear('Yerba', { codigosBarras: ['7790895000997'] });
      await ajustar(yerba.id, 'SUMAR', 3);
      const res = await escanear('7790895000997').expect(200);
      expect(res.body).toEqual({
        id: yerba.id,
        sku: 'P-00001',
        nombre: 'Yerba',
        variante: null,
        unidadMedida: 'UNIDAD',
        controlaVencimiento: false,
        cantidad: '3',
        unidades: '1',
        presentacion: null,
      });
      const norte = await crearSucursal('Norte');
      const enNorte = await escanear('7790895000997', dueno, norte);
      expect(enNorte.body.cantidad).toBe('0');

      const remera = await crear('Remera', {
        sku: 'REM',
        variantes: {
          atributos: ['Talle'],
          combinaciones: [
            { valores: ['M'], codigosBarras: ['REM-M'] },
            { valores: ['L'] },
          ],
        },
      });
      const variante = await escanear('REM-M').expect(200);
      expect(variante.body).toMatchObject({
        id: remera.variantes[0].id,
        variante: 'M',
      });
      const grupo = await escanear('REM').expect(409);
      expect(grupo.body.message).toContain('Remera tiene variantes');
    });

    it('avisa si no existe o está inactivo', async () => {
      const { id } = await crear('Yerba', { codigosBarras: ['VIEJO1'] });
      await prisma.producto.update({ where: { id }, data: { activo: false } });
      const inactivo = await escanear('VIEJO1').expect(409);
      expect(inactivo.body.message).toContain('Yerba está inactivo');
      const nada = await escanear('OTRO1').expect(404);
      expect(nada.body.codigo).toBe('CODIGO_SIN_PRODUCTO');
    });

    it('pide el permiso y la sucursal', async () => {
      await crear('Yerba', { codigosBarras: ['YER1'] });
      const norte = await crearSucursal('Norte');
      const encargado = await conRol('ENCARGADO', [norte]);
      const empleado = await conRol('EMPLEADO', [central]);
      await escanear('YER1', encargado).expect(403);
      await escanear('YER1', encargado, norte).expect(200);
      await escanear('YER1', empleado).expect(403);
      await escanear('YER1', dueno, 'x').expect(400);
    });
  });

  describe('regla de stock negativo', () => {
    it('sin permitirlo, rechaza e informa cuánto hay', async () => {
      const { id } = await crear('Yerba');
      await ajustar(id, 'SUMAR', 3);
      const res = await ajustar(id, 'RESTAR', 5);
      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({
        codigo: 'STOCK_INSUFICIENTE',
        faltantes: [{ productoId: id, disponible: '3' }],
        message: expect.stringMatching(
          /^No hay stock suficiente en .*: Yerba \(hay 3\)$/,
        ),
      });
      expect(await stockDe(id)).toBe(3);
      expect(await movimientos()).toHaveLength(1);
      // Justo lo que hay, sí.
      expect((await ajustar(id, 'RESTAR', 3)).status).toBe(200);
    });

    it('con aviso, lo registra y lo advierte', async () => {
      await permitirNegativo();
      const { id } = await crear('Yerba');
      const res = await ajustar(id, 'RESTAR', 5);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ stock: '-5', enNegativo: true });
      expect(await stockDe(id)).toBe(-5);
    });

    it('si dejó de permitirse, un negativo se puede reponer de a poco', async () => {
      await permitirNegativo();
      const { id } = await crear('Yerba');
      await ajustar(id, 'RESTAR', 5);
      await prisma.negocio.update({
        where: { id: negocioId },
        data: { stockNegativo: 'NO_PERMITIR' },
      });
      const res = await ajustar(id, 'SUMAR', 2);
      expect(res.body).toEqual({ stock: '-3', enNegativo: false });
      expect((await ajustar(id, 'RESTAR', 1)).status).toBe(409);
      expect((await ajustar(id, 'FIJAR', 4)).status).toBe(200);
    });

    // Es la misma para todo lo que mueva stock: ventas, transferencias…
    it('en una operación de varios productos, si uno no alcanza no se mueve ninguno', async () => {
      const yerba = await crear('Yerba');
      const te = await crear('Té');
      await ajustar(yerba.id, 'SUMAR', 10);
      await ajustar(te.id, 'SUMAR', 4);
      const sacar = (lineas: [string, number][]) =>
        prisma.deEmpresa(negocioId).$transaction((tx) =>
          registrarMovimientos(tx, negocioId, {
            tipo: 'AJUSTE',
            sucursalId: central,
            usuarioId: null,
            movimientos: lineas.map(([productoId, cantidad]) => ({
              productoId,
              cantidad: -cantidad,
            })),
          }),
        );
      // El té va en dos líneas: juntas no alcanzan.
      const lineas: [string, number][] = [
        [yerba.id, 2],
        [te.id, 3],
        [te.id, 3],
      ];
      await expect(sacar(lineas)).rejects.toThrow('Té (hay 4)');
      expect([await stockDe(yerba.id), await stockDe(te.id)]).toEqual([10, 4]);
      await permitirNegativo();
      expect(await sacar(lineas)).toEqual({
        enNegativo: [te.id],
        sinReserva: [],
      });
      expect([await stockDe(yerba.id), await stockDe(te.id)]).toEqual([8, -2]);
    });
  });
});
