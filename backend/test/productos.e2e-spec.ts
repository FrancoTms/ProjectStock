import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import type { ClaveRol } from './../src/permisos/catalogo.js';
import { cargarPlanes } from './../src/planes/cargar-planes.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { verificadorCorrecto } from './../src/productos/codigos-barras.js';
import { errorDeCantidad } from './../src/productos/unidades.js';
import { borrarEmpresas } from './borrar-empresas.js';
import { borrarUsuarios } from './borrar-usuarios.js';
import { verificarCorreo } from './verificar-correo.js';

describe('Alta de productos (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@productos-e2e.test';
  const SUFIJO = ' productos-e2e';
  const password = 'Segura123';
  const YERBA = { nombre: 'Yerba', unidadMedida: 'UNIDAD', precioVenta: 100 };

  let dueno: string;
  let negocioId: string;

  const servidor = () => request(app.getHttpServer());
  const crear = (datos: object, token = dueno) =>
    servidor()
      .post('/api/productos')
      .set('Authorization', `Bearer ${token}`)
      .send(datos);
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
  const cuantos = () => prisma.producto.count({ where: { negocioId } });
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
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  it('con lo obligatorio queda activo y con stock 0 en todas las sucursales', async () => {
    const norte = await crearSucursal('Norte');
    await prisma.sucursal.update({
      where: { id: norte },
      data: { activa: false },
    });
    const { body } = await crear(YERBA).expect(201);
    expect(body).toMatchObject({
      sku: 'P-00001',
      nombre: 'Yerba',
      unidadMedida: 'UNIDAD',
      precioVenta: '100',
      descripcion: null,
      alicuotaIva: null,
      codigosBarras: [],
      activo: true,
    });

    // Una sucursal posterior también arranca con todos los productos.
    await crearSucursal('Sur');
    const stock = await prisma.stock.findMany({
      where: { productoId: body.id },
      select: { cantidad: true, sucursal: { select: { nombre: true } } },
    });
    expect(
      stock.map((s) => [s.sucursal.nombre, Number(s.cantidad)]).sort(),
    ).toEqual([
      ['Casa central', 0],
      ['Norte', 0],
      ['Sur', 0],
    ]);
  });

  it('guarda los datos opcionales, sin espacios de más', async () => {
    const { body } = await crear({
      nombre: '  Queso cremoso ',
      unidadMedida: 'KG',
      precioVenta: 8999.99,
      precioCosto: 0,
      sku: ' QC-1 ',
      codigosBarras: [' 7790001 '],
      descripcion: ' Horma ',
      alicuotaIva: 10.5,
    }).expect(201);
    expect(body).toMatchObject({
      nombre: 'Queso cremoso',
      sku: 'QC-1',
      codigosBarras: ['7790001'],
      descripcion: 'Horma',
    });
    expect(body).not.toHaveProperty('precioCosto');
    const guardado = await prisma.producto.findUniqueOrThrow({
      where: { id: body.id },
      include: { codigosBarras: true },
    });
    expect(Number(guardado.precioVenta)).toBe(8999.99);
    expect(Number(guardado.precioCosto)).toBe(0);
    expect(Number(guardado.alicuotaIva)).toBe(10.5);
    expect(guardado.codigosBarras).toMatchObject([
      { codigo: '7790001', negocioId },
    ]);
  });

  it.each([
    [{ nombre: ' ' }, 'El nombre del producto es obligatorio'],
    [{ nombre: undefined }, 'El nombre del producto es obligatorio'],
    [{ unidadMedida: undefined }, 'Elegí la unidad de medida'],
    [{ unidadMedida: 'CAJA' }, 'Elegí la unidad de medida'],
    [{ precioVenta: undefined }, 'El precio de venta tiene que ser un número'],
    [{ precioVenta: -1 }, 'El precio de venta tiene que ser un número'],
    [{ precioVenta: 1.234 }, 'El precio de venta tiene que ser un número'],
    [{ precioVenta: '100' }, 'El precio de venta tiene que ser un número'],
    [{ precioVenta: 1e10 }, 'El precio de venta es demasiado alto'],
    [{ precioCosto: -0.01 }, 'El costo tiene que ser un número'],
    [{ alicuotaIva: 20 }, 'Elegí una alícuota de IVA de la lista'],
    [
      { codigosBarras: ['77 90'] },
      'El código de barras no puede tener espacios',
    ],
    [{ negocioId: 'otro' }, 'negocioId should not exist'],
  ])('no crea el producto con %o', async (cambio, mensaje) => {
    const res = await crear({ ...YERBA, ...cambio }).expect(400);
    expect(res.body.message.join()).toContain(mensaje);
    expect(await cuantos()).toBe(0);
  });

  it('informa todos los errores juntos', async () => {
    const res = await crear({ precioVenta: -5 }).expect(400);
    expect(res.body.message).toEqual(
      expect.arrayContaining([
        'El nombre del producto es obligatorio',
        'Elegí la unidad de medida',
        'El precio de venta tiene que ser un número desde 0, con hasta dos decimales',
      ]),
    );
  });

  describe('SKU', () => {
    it('no se repite en la empresa, sin distinguir mayúsculas', async () => {
      await crear({ ...YERBA, sku: 'YER-1' }).expect(201);
      const res = await crear({ ...YERBA, sku: 'yer-1' }).expect(409);
      expect(res.body).toMatchObject({
        codigo: 'SKU_REPETIDO',
        message: 'Ese SKU ya lo usa "Yerba"',
      });
      expect(await cuantos()).toBe(1);
    });

    it('vacío lo genera el sistema, sin chocar con los escritos a mano', async () => {
      const skuDe = async (datos: object) =>
        (await crear({ ...YERBA, ...datos }).expect(201)).body.sku;
      expect(await skuDe({ sku: '' })).toBe('P-00001');
      await skuDe({ sku: 'P-00007' });
      await skuDe({ sku: 'p-9' });
      await skuDe({ sku: 'P-50X' });
      expect(await skuDe({ sku: null })).toBe('P-00010');
    });

    it('altas a la vez reciben SKU distintos', async () => {
      const altas = await Promise.all(
        Array.from({ length: 5 }, () => crear(YERBA)),
      );
      expect(altas.map((res) => res.body.sku).sort()).toEqual([
        'P-00001',
        'P-00002',
        'P-00003',
        'P-00004',
        'P-00005',
      ]);
    });
  });

  describe('código de barras', () => {
    const CODIGO = { codigosBarras: ['7790001'] };

    it('no puede estar en dos productos activos, y dice en cuál está', async () => {
      await crear({ ...YERBA, ...CODIGO }).expect(201);
      const res = await crear({ ...YERBA, nombre: 'Té', ...CODIGO }).expect(
        409,
      );
      expect(res.body).toMatchObject({
        codigo: 'CODIGO_BARRAS_REPETIDO',
        message: 'El código de barras 7790001 ya lo usa "Yerba" (SKU P-00001)',
      });
      expect(await cuantos()).toBe(1);

      await prisma.producto.updateMany({
        where: { negocioId },
        data: { activo: false },
      });
      await crear({ ...YERBA, nombre: 'Té', ...CODIGO }).expect(201);
    });

    it('dos altas a la vez con el mismo código: entra una sola', async () => {
      const altas = await Promise.all([
        crear({ ...YERBA, ...CODIGO }),
        crear({ ...YERBA, ...CODIGO }),
      ]);
      expect(altas.map((res) => res.status).sort()).toEqual([201, 409]);
    });

    it('un producto puede tener varios, y ninguno puede estar en otro', async () => {
      const codigosBarras = ['7790895000997', ' INT-1 ', ''];
      const { body } = await crear({ ...YERBA, codigosBarras }).expect(201);
      expect(body.codigosBarras).toEqual(['7790895000997', 'INT-1']);
      expect(
        await prisma.codigoBarras.count({ where: { productoId: body.id } }),
      ).toBe(2);
      const res = await crear({
        ...YERBA,
        codigosBarras: ['OTRO', 'int-1'],
      }).expect(409);
      expect(res.body.message).toContain('INT-1 ya lo usa "Yerba"');
      await crear({ ...YERBA, codigosBarras: ['X', 'x'] }).expect(409);
      expect(await cuantos()).toBe(1);
    });

    it('hasta 20 por producto', async () => {
      const codigos = (cuantosCodigos: number) =>
        Array.from({ length: cuantosCodigos }, (_, i) => `C${i}`);
      await crear({ ...YERBA, codigosBarras: codigos(21) }).expect(400);
      await crear({ ...YERBA, codigosBarras: codigos(20) }).expect(201);
      await crear({ ...YERBA, codigosBarras: 'C99' }).expect(400);
      await crear({ ...YERBA, codigosBarras: [99] }).expect(400);
    });

    it('rechaza uno de fábrica con el verificador mal, y dice en qué variante', async () => {
      const res = await crear({
        ...YERBA,
        codigosBarras: ['INT-1', '7790895000998'],
      }).expect(400);
      expect(res.body).toMatchObject({ codigo: 'CODIGO_BARRAS_INVALIDO' });
      expect(res.body.message).toContain('7790895000998');
      expect(await cuantos()).toBe(0);
    });

    it.each([
      ['4006381333931', true], // EAN-13
      ['4006381333932', false],
      ['96385074', true], // EAN-8
      ['96385075', false],
      ['036000291452', true], // UPC
      ['036000291453', false],
      ['04252614', true], // UPC-E
      ['04252615', false],
      ['1234567', true], // Internos
      ['12345678901234', true],
      ['INT-12345678', true],
    ])('verificador de %s: %s', (codigo, correcto) => {
      expect(verificadorCorrecto(codigo)).toBe(correcto);
    });
  });

  it('un producto y una sucursal creados a la vez no quedan sin stock', async () => {
    await Promise.all([
      crear(YERBA).expect(201),
      crearSucursal('Norte'),
      crear(YERBA).expect(201),
      crearSucursal('Sur'),
    ]);
    // 2 productos × 3 sucursales.
    expect(await prisma.stock.count({ where: { negocioId } })).toBe(6);
  });

  it('otra empresa puede usar el mismo SKU y código, y tiene su propia numeración', async () => {
    const datos = { ...YERBA, codigosBarras: ['7790001'] };
    await crear({ ...datos, sku: 'P-00001' }).expect(201);
    const otro = await registrar('otro');
    const otraEmpresa = await crearEmpresa(otro, 'Kiosco');
    const { body } = await crear(datos, otro).expect(201);
    expect(body.sku).toBe('P-00001');
    const stock = await prisma.stock.findMany({
      where: { productoId: body.id },
      include: { sucursal: true },
    });
    expect(stock.map((s) => s.sucursal.negocioId)).toEqual([otraEmpresa]);
  });

  describe('permisos', () => {
    it('el Encargado puede; el Empleado, no', async () => {
      await crear(YERBA, await conRol('ENCARGADO')).expect(201);
      const res = await crear(YERBA, await conRol('EMPLEADO')).expect(403);
      expect(res.body).toMatchObject({
        codigo: 'SIN_PERMISO',
        permiso: 'productos.editar',
      });
      expect(await cuantos()).toBe(1);
    });

    it('sin permiso para ver costos no se puede cargar uno', async () => {
      const token = await conRol('ENCARGADO');
      await quitarPermiso('ENCARGADO', 'costos.ver');
      const res = await crear({ ...YERBA, precioCosto: 50 }, token).expect(403);
      expect(res.body.permiso).toBe('costos.ver');
      await crear({ ...YERBA, precioCosto: null }, token).expect(201);
    });
  });

  describe('precio por debajo del costo', () => {
    it('se rechaza hasta que se confirma', async () => {
      const datos = { ...YERBA, precioVenta: 99.99, precioCosto: 100 };
      const { body } = await crear(datos).expect(409);
      expect(body).toMatchObject({
        codigo: 'PRECIO_BAJO_COSTO',
        message: 'El precio de venta de Yerba queda por debajo del costo',
        variantes: [],
      });
      expect(await cuantos()).toBe(0);
      await crear({ ...datos, aunqueBajoCosto: true }).expect(201);
    });

    it('al costo justo, o sin costo cargado, no hace falta confirmar', async () => {
      await crear({ ...YERBA, precioVenta: 100, precioCosto: 100 }).expect(201);
      await crear({ ...YERBA, precioVenta: 0 }).expect(201);
      await crear({ ...YERBA, precioVenta: 0, precioCosto: 0 }).expect(201);
    });

    it('con variantes, indica cuáles; el del producto no cuenta si ninguna lo usa', async () => {
      const variantes = (precios: (number | null)[]) => ({
        atributos: ['Talle'],
        combinaciones: precios.map((precioVenta, i) => ({
          valores: [['S', 'M', 'L'][i]],
          precioVenta,
        })),
      });
      const datos = { ...YERBA, precioVenta: 50, precioCosto: 80 };
      const { body } = await crear({
        ...datos,
        variantes: variantes([null, 100, 70]),
      }).expect(409);
      expect(body).toMatchObject({
        codigo: 'PRECIO_BAJO_COSTO',
        message: 'El precio de venta de 2 variantes queda por debajo del costo',
        variantes: ['S', 'L'],
      });
      await crear({ ...datos, variantes: variantes([100, 120]) }).expect(201);
    });
  });

  it('queda en el registro de actividad, sin el costo', async () => {
    const { body } = await crear({
      ...YERBA,
      precioCosto: 50,
      alicuotaIva: 21,
    }).expect(201);
    const registro = await prisma.auditoria.findFirstOrThrow({
      where: { negocioId, accion: 'producto.crear' },
    });
    expect(registro).toMatchObject({ entidadId: body.id, entidad: 'Yerba' });
    const cambios = registro.cambios as { campo: string; despues: unknown }[];
    expect(cambios.map(({ campo, despues }) => [campo, despues])).toEqual([
      ['nombre', 'Yerba'],
      ['sku', 'P-00001'],
      ['unidadMedida', 'UNIDAD'],
      ['precioVenta', 100],
      ['alicuotaIva', 21],
    ]);
  });

  describe('variantes (HU-02-17)', () => {
    const REMERA = {
      nombre: 'Remera',
      unidadMedida: 'UNIDAD',
      precioVenta: 1000,
    };
    const conVariantes = (combinaciones: object[], datos: object = {}) => ({
      ...REMERA,
      ...datos,
      variantes: { atributos: ['Talle', 'Color'], combinaciones },
    });
    const M_ROJO = { valores: ['M', 'Rojo'] };
    const L_AZUL = { valores: ['L', 'Azul'] };

    it('crea solo las elegidas, cada una con su SKU, código, precio y stock', async () => {
      await crearSucursal('Norte');
      const { body } = await crear(
        conVariantes([
          M_ROJO,
          {
            valores: [' L ', 'Azul  marino'],
            sku: 'REM-L',
            codigosBarras: ['7790002'],
            precioVenta: 1200.5,
          },
        ]),
      ).expect(201);
      expect(body).toMatchObject({ sku: 'P-00001', codigosBarras: [] });
      expect(body.variantes).toMatchObject([
        {
          variante: 'M / Rojo',
          sku: 'P-00001-M-ROJO',
          precioVenta: '1000',
          codigosBarras: [],
        },
        {
          variante: 'L / Azul marino',
          sku: 'REM-L',
          precioVenta: '1200.5',
          codigosBarras: ['7790002'],
        },
      ]);

      await crearSucursal('Sur');
      const guardado = await prisma.producto.findUniqueOrThrow({
        where: { id: body.id },
        include: {
          stock: true,
          atributos: { orderBy: { posicion: 'asc' } },
          variantes: {
            orderBy: { ordenVariante: 'asc' },
            include: {
              stock: true,
              codigosBarras: true,
              valoresVariante: { orderBy: { posicion: 'asc' } },
            },
          },
        },
      });
      expect(guardado.conVariantes).toBe(true);
      expect(guardado.stock).toEqual([]);
      expect(guardado.atributos.map((a) => a.nombre)).toEqual([
        'Talle',
        'Color',
      ]);
      expect(
        guardado.variantes.map((v) => [
          v.nombre,
          v.valoresVariante.map((x) => x.valor),
          v.precioPropio,
          v.stock.map((s) => Number(s.cantidad)),
        ]),
      ).toEqual([
        ['Remera', ['M', 'Rojo'], false, [0, 0, 0]],
        ['Remera', ['L', 'Azul marino'], true, [0, 0, 0]],
      ]);
    });

    it('un producto sin variantes sigue igual', async () => {
      const { body } = await crear({ ...YERBA, variantes: null }).expect(201);
      expect(body.variantes).toEqual([]);
      const guardado = await prisma.producto.findUniqueOrThrow({
        where: { id: body.id },
        include: { stock: true },
      });
      expect(guardado).toMatchObject({
        conVariantes: false,
        productoPadreId: null,
        variante: null,
      });
      expect(guardado.stock).toHaveLength(1);
    });

    it('copia el costo y el IVA, y no muestra el costo', async () => {
      const { body } = await crear(
        conVariantes([M_ROJO], { precioCosto: 400, alicuotaIva: 21 }),
      ).expect(201);
      expect(JSON.stringify(body)).not.toContain('recioCosto');
      const [variante] = await prisma.producto.findMany({
        where: { productoPadreId: body.id },
      });
      expect(Number(variante.precioCosto)).toBe(400);
      expect(Number(variante.alicuotaIva)).toBe(21);
    });

    it('los SKU generados no se repiten entre sí ni con los que ya hay', async () => {
      await crear({ ...YERBA, sku: 'REM-SM-ROJO' }).expect(201);
      const { body } = await crear(
        conVariantes(
          [
            { valores: ['S/M', 'Rojo'] },
            { valores: ['SM', 'Rojo'] },
            { valores: ['L', 'Marrón oscuro'] },
            { valores: ['L', 'Marrón oscuro mate'] },
          ],
          { sku: 'REM' },
        ),
      ).expect(201);
      expect(body.variantes.map((v: { sku: string }) => v.sku)).toEqual([
        'REM-SM-ROJO-2',
        'REM-SM-ROJO-3',
        'REM-L-MARRONOS',
        'REM-L-MARRONOS-2',
      ]);
    });

    it('un SKU largo se recorta para que entren los valores', async () => {
      const sku = 'X'.repeat(50);
      const { body } = await crear(conVariantes([M_ROJO], { sku })).expect(201);
      expect(body.variantes[0].sku).toBe(`${'X'.repeat(43)}-M-ROJO`);
    });

    it('acepta 200 variantes', async () => {
      const combinaciones = Array.from({ length: 200 }, (_, i) => ({
        valores: [String(i), 'Rojo'],
      }));
      const { body } = await crear(conVariantes(combinaciones)).expect(201);
      expect(body.variantes).toHaveLength(200);
      expect(await prisma.stock.count({ where: { negocioId } })).toBe(200);
      await crear(
        conVariantes([...combinaciones, { valores: ['200', 'Rojo'] }]),
      ).expect(400);
    });

    it.each([
      [[], 'Elegí entre 1 y 200 variantes'],
      [[{ valores: ['M'] }], 'un valor en cada atributo'],
      [[{ valores: ['M', ' '] }], 'un valor en cada atributo'],
      [[{ valores: 'M' }], 'un valor en cada atributo'],
      [[M_ROJO, { valores: ['m', 'ROJO'] }], 'Hay dos variantes iguales'],
      [
        [{ valores: ['36 / 37', 'A'] }, { valores: ['36/37', 'a'] }],
        'Hay dos variantes iguales',
      ],
      [[{ ...M_ROJO, precioVenta: -1 }], 'El precio de venta'],
      [[{ ...M_ROJO, codigosBarras: ['7 7'] }], 'no puede tener espacios'],
      [[{ ...M_ROJO, precioCosto: 5 }], 'should not exist'],
    ])('no crea nada con %j', async (combinaciones, mensaje) => {
      const res = await crear(conVariantes(combinaciones as object[])).expect(
        400,
      );
      expect([res.body.message].flat().join()).toContain(mensaje);
      expect(await cuantos()).toBe(0);
    });

    it.each([
      [[], 'Definí entre 1 y 3 atributos'],
      [['A', 'B', 'C', 'D'], 'Definí entre 1 y 3 atributos'],
      [['Talle', 'talle'], 'Hay dos atributos con el mismo nombre'],
      [['Talle', ''], 'Ingresá el nombre de cada atributo'],
    ])('no acepta los atributos %j', async (atributos, mensaje) => {
      const res = await crear({
        ...REMERA,
        variantes: { atributos, combinaciones: [M_ROJO] },
      }).expect(400);
      expect([res.body.message].flat().join()).toContain(mensaje);
    });

    it('el código de barras va en cada variante, no en el producto', async () => {
      const res = await crear(
        conVariantes([M_ROJO], { codigosBarras: ['7790001'] }),
      ).expect(400);
      expect(res.body.message).toContain('van en cada una');
    });

    it('dice en qué variante se repite el SKU o el código, y no crea nada', async () => {
      await crear(
        conVariantes([{ ...M_ROJO, sku: 'ROJA', codigosBarras: ['7790001'] }]),
      ).expect(201);
      const antes = await cuantos();
      const rechazo = async (combinaciones: object[]) =>
        (await crear(conVariantes(combinaciones)).expect(409)).body;

      expect(await rechazo([M_ROJO, { ...L_AZUL, sku: 'roja' }])).toMatchObject(
        {
          codigo: 'SKU_REPETIDO',
          combinacion: 1,
          message: 'Ese SKU ya lo usa "Remera (M / Rojo)"',
        },
      );
      expect(
        await rechazo([M_ROJO, { ...L_AZUL, codigosBarras: ['7790001'] }]),
      ).toMatchObject({ codigo: 'CODIGO_BARRAS_REPETIDO', combinacion: 1 });
      const invalido = await crear(
        conVariantes([M_ROJO, { ...L_AZUL, codigosBarras: ['96385075'] }]),
      ).expect(400);
      expect(invalido.body).toMatchObject({
        codigo: 'CODIGO_BARRAS_INVALIDO',
        combinacion: 1,
      });
      expect(
        await rechazo([
          { ...M_ROJO, codigosBarras: ['5'] },
          { ...L_AZUL, codigosBarras: ['5'] },
        ]),
      ).toMatchObject({
        codigo: 'CODIGO_BARRAS_REPETIDO',
        combinacion: 1,
        message: 'El código de barras 5 está repetido',
      });
      expect(
        await rechazo([
          { ...M_ROJO, sku: 'A' },
          { ...L_AZUL, sku: 'a' },
        ]),
      ).toMatchObject({ codigo: 'SKU_REPETIDO', combinacion: 1 });
      // La base no distingue los emojis: se rechaza igual, sin error interno.
      await rechazo([{ valores: ['M', '🔴'] }, { valores: ['M', '🔵'] }]);
      expect(await cuantos()).toBe(antes);
    });

    it('hace falta un plan que las incluya; el producto simple, no', async () => {
      await prisma.suscripcion.update({
        where: { negocioId },
        data: { plan: { connect: { codigo: 'BASICO' } } },
      });
      const res = await crear(conVariantes([M_ROJO])).expect(403);
      expect(res.body).toMatchObject({
        codigo: 'FUNCION_NO_INCLUIDA',
        funcion: 'PRODUCTOS_AVANZADOS',
      });
      await crear(YERBA).expect(201);
      expect(await cuantos()).toBe(1);
    });

    it('queda un solo registro de actividad, con las variantes', async () => {
      const { body } = await crear(conVariantes([M_ROJO, L_AZUL])).expect(201);
      const registros = await prisma.auditoria.findMany({
        where: { negocioId, accion: 'producto.crear' },
      });
      expect(registros).toHaveLength(1);
      expect(registros[0].entidadId).toBe(body.id);
      expect(registros[0].cambios).toContainEqual({
        campo: 'variantes',
        antes: null,
        despues: ['L / Azul', 'M / Rojo'],
      });
    });

    it('la base no deja agrupar con un producto de otra empresa', async () => {
      const { body } = await crear(YERBA).expect(201);
      const otraEmpresa = await crearEmpresa(await registrar('otro'), 'Kiosco');
      await expect(
        prisma.producto.create({
          data: {
            ...REMERA,
            unidadMedida: 'UNIDAD',
            negocioId: otraEmpresa,
            sku: 'X',
            productoPadreId: body.id,
          },
        }),
      ).rejects.toMatchObject({ code: 'P2003' });
    });
  });

  it('las cantidades por unidad son enteras; las demás, con hasta 3 decimales', () => {
    expect(errorDeCantidad('UNIDAD', 3)).toBeNull();
    expect(errorDeCantidad('UNIDAD', 1.5)).toContain('entera');
    for (const unidad of ['KG', 'G', 'LITRO', 'ML', 'METRO'] as const) {
      expect(errorDeCantidad(unidad, 0.125)).toBeNull();
      expect(errorDeCantidad(unidad, 0.1255)).toContain('3 decimales');
    }
    expect(errorDeCantidad('KG', Number.NaN)).toContain('no es válida');
  });
});
