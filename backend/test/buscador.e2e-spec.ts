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

type Resultado = {
  productos?: {
    resultados: {
      id: string;
      nombre: string;
      sku: string;
      imagen: string | null;
      variante: string | null;
    }[];
    hayMas: boolean;
  };
};

describe('Buscador global (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@buscador-e2e.test';
  const SUFIJO = ' buscador-e2e';
  const password = 'Segura123';

  let dueno: string;
  let negocioId: string;

  const servidor = () => request(app.getHttpServer());
  const crear = async (nombre: string, datos: object = {}, token = dueno) => {
    const res = await servidor()
      .post('/api/productos')
      .set('Authorization', `Bearer ${token}`)
      .send({ nombre, unidadMedida: 'UNIDAD', precioVenta: 100, ...datos })
      .expect(201);
    return res.body as { id: string; variantes: { id: string }[] };
  };
  const pedir = (buscar?: string, token = dueno) =>
    servidor()
      .get('/api/buscador')
      .query({ buscar })
      .set('Authorization', `Bearer ${token}`);
  const encontrar = async (buscar: string, token = dueno) =>
    ((await pedir(buscar, token).expect(200)).body as Resultado).productos;
  const nombres = async (buscar: string, token = dueno) =>
    (await encontrar(buscar, token))?.resultados.map((p) => p.nombre);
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

  it('encuentra productos por nombre, SKU o código de barras', async () => {
    const yerba = await crear('Yerba Playadito', {
      sku: 'YER-01',
      codigosBarras: ['7790387000016'],
    });
    await crear('Azúcar');
    const esperado = {
      resultados: [
        {
          id: yerba.id,
          nombre: 'Yerba Playadito',
          sku: 'YER-01',
          imagen: null,
          variante: null,
        },
      ],
      hayMas: false,
    };
    for (const buscar of ['playa', 'yer-01', '7790387000016', '  yerba ']) {
      expect(await encontrar(buscar)).toEqual(esperado);
    }
    // Sin distinguir tildes.
    expect(await nombres('azucar')).toEqual(['Azúcar']);
    expect(await encontrar('café')).toEqual({ resultados: [], hayMas: false });
  });

  it('un producto con variantes ocupa un solo lugar y dice cuál se encontró', async () => {
    const { id } = await crear('Remera', REMERA);
    const entero = { id, nombre: 'Remera', variante: null };
    const roja = { id, sku: 'REM-ROJA', variante: 'M / Rojo' };
    for (const [buscar, esperado] of [
      ['remera', entero],
      ['remera rojo', roja],
      ['rem-roja', roja],
      ['7790002', roja],
    ] as const) {
      const encontrados = await encontrar(buscar);
      expect(encontrados?.resultados).toEqual([
        expect.objectContaining(esperado),
      ]);
    }
  });

  it('pone primero el del código exacto y después los que empiezan así', async () => {
    await crear('Agua con gas');
    await crear('Bidón de agua');
    await crear('Zapallo', { sku: 'AGUA' });
    expect(await nombres('agua')).toEqual([
      'Zapallo',
      'Agua con gas',
      'Bidón de agua',
    ]);
  });

  it('trae hasta 6 y avisa si hay más', async () => {
    for (let i = 1; i <= 6; i++) await crear(`Galletitas ${i}`);
    expect(await encontrar('galletitas')).toMatchObject({ hayMas: false });
    await crear('Galletitas 7');
    const encontrados = await encontrar('galletitas');
    expect(encontrados?.resultados).toHaveLength(6);
    expect(encontrados?.hayMas).toBe(true);
  });

  it('no muestra los productos inactivos', async () => {
    const { id } = await crear('Yerba');
    await prisma.producto.update({ where: { id }, data: { activo: false } });
    expect(await nombres('yerba')).toEqual([]);
  });

  it('toma los comodines como texto', async () => {
    await crear('Descuento 50% off');
    await crear('Descuento 500');
    expect(await nombres('50%')).toEqual(['Descuento 50% off']);
    expect(await nombres('__')).toEqual([]);
  });

  it('pide entre 2 y 100 caracteres', async () => {
    for (const buscar of [undefined, '', 'a', ' a ', 'a'.repeat(101)]) {
      await pedir(buscar).expect(400);
    }
    const res = await pedir('a').expect(400);
    expect(res.body.message).toEqual(['Escribí al menos 2 caracteres']);
  });

  it('no muestra nada de otra empresa', async () => {
    await crear('Yerba', { codigosBarras: ['7790001'] });
    const otro = await registrar('otro');
    await crearEmpresa(otro, 'Kiosco');
    expect(await nombres('yerba', otro)).toEqual([]);
    expect(await nombres('7790001', otro)).toEqual([]);
    const propia = await crear('Yerba ajena', {}, otro);
    const encontrados = await encontrar('yerba', otro);
    expect(encontrados?.resultados.map((p) => p.id)).toEqual([propia.id]);
    expect(await nombres('yerba')).toEqual(['Yerba']);
  });

  it('busca solo en los módulos que el usuario puede ver', async () => {
    await crear('Yerba');
    const empleado = await conRol('EMPLEADO');
    expect(await nombres('yerba', empleado)).toEqual(['Yerba']);
    await quitarPermiso('EMPLEADO', 'productos.ver');
    const res = await pedir('yerba', empleado).expect(200);
    expect(res.body).toEqual({});
  });

  it('pide sesión y empresa', async () => {
    await servidor()
      .get('/api/buscador')
      .query({ buscar: 'yerba' })
      .expect(401);
    await pedir('yerba', await registrar('sola')).expect(403);
  });
});
