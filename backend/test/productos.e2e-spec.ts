import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import type { ClaveRol } from './../src/permisos/catalogo.js';
import { cargarPlanes } from './../src/planes/cargar-planes.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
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
      codigoBarras: ' 7790001 ',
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
    [{ codigoBarras: '77 90' }, 'El código de barras no puede tener espacios'],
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
    const CODIGO = { codigoBarras: '7790001' };

    it('no puede estar en dos productos activos, y dice en cuál está', async () => {
      await crear({ ...YERBA, ...CODIGO }).expect(201);
      const res = await crear({ ...YERBA, nombre: 'Té', ...CODIGO }).expect(
        409,
      );
      expect(res.body).toMatchObject({
        codigo: 'CODIGO_BARRAS_REPETIDO',
        message: 'Ese código de barras ya lo usa "Yerba" (SKU P-00001)',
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
    const datos = { ...YERBA, codigoBarras: '7790001' };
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
