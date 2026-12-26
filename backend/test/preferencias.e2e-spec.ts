import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { Prisma } from './../src/generated/prisma/client.js';
import { cargarPlanes } from './../src/planes/cargar-planes.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { borrarEmpresas } from './borrar-empresas.js';
import { borrarUsuarios } from './borrar-usuarios.js';
import { verificarCorreo } from './verificar-correo.js';

describe('Preferencias de la empresa (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@preferencias-e2e.test';
  const SUFIJO = ' preferencias-e2e';
  const password = 'Segura123';

  let dueno: string;
  let negocioId: string;

  const servidor = () => request(app.getHttpServer());
  const como = (token: string) => ({
    get: (url: string) =>
      servidor().get(url).set('Authorization', `Bearer ${token}`),
    patch: (url: string) =>
      servidor().patch(url).set('Authorization', `Bearer ${token}`),
  });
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
  // El empleado por defecto no tiene empresa.editar.
  const empleado = async () => {
    const token = await registrar('empleado');
    const rol = await prisma.rol.findFirstOrThrow({
      where: { negocioId, clave: 'EMPLEADO' },
    });
    await prisma.usuario.update({
      where: { email: `empleado${DOMINIO}` },
      data: { negocioId, rolId: rol.id },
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
  });

  afterEach(() => vi.restoreAllMocks());

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  const RUTA = '/api/empresas/actual/preferencias';
  const DIAS_INVALIDOS =
    'Los días de anticipación tienen que ser un número entero entre 1 y 365';
  const INICIALES = {
    moneda: 'ARS',
    zonaHoraria: 'America/Argentina/Buenos_Aires',
    stockNegativo: 'NO_PERMITIR',
    diasAvisoVencimiento: 30,
  };
  // Lo que recibe cualquier usuario para mostrar fechas e importes.
  const vigentes = async (token: string) => {
    const res = await como(token).get('/api/empresas/actual').expect(200);
    const { moneda, zonaHoraria, stockNegativo, diasAvisoVencimiento } =
      res.body.empresa;
    return { moneda, zonaHoraria, stockNegativo, diasAvisoVencimiento };
  };

  it('una empresa nueva queda en pesos, con hora de Argentina y sin stock negativo', async () => {
    const res = await como(dueno).get(RUTA).expect(200);
    expect(res.body).toEqual({ ...INICIALES, monedaEditable: true });
    expect(await vigentes(dueno)).toEqual(INICIALES);
  });

  it('los cambios rigen para todos los usuarios de la empresa, sin volver a ingresar', async () => {
    const token = await empleado();
    expect(await vigentes(token)).toEqual(INICIALES);
    const nuevas = {
      moneda: 'UYU',
      zonaHoraria: 'America/Montevideo',
      stockNegativo: 'PERMITIR_CON_AVISO',
      diasAvisoVencimiento: 45,
    };
    const res = await como(dueno).patch(RUTA).send(nuevas).expect(200);
    expect(res.body).toEqual({ ...nuevas, monedaEditable: true });
    expect(await vigentes(token)).toEqual(nuevas);
  });

  it('se puede cambiar una sola preferencia', async () => {
    await como(dueno)
      .patch(RUTA)
      .send({ stockNegativo: 'PERMITIR_CON_AVISO' })
      .expect(200);
    expect(await vigentes(dueno)).toEqual({
      ...INICIALES,
      stockNegativo: 'PERMITIR_CON_AVISO',
    });
  });

  it('no afecta a las demás empresas', async () => {
    const otro = await registrar('otro');
    await crearEmpresa(otro, 'Otra');
    await como(dueno).patch(RUTA).send({ moneda: 'USD' }).expect(200);
    expect(await vigentes(otro)).toEqual(INICIALES);
  });

  it.each([
    ['moneda', 'XXX', 'Elegí una moneda de la lista'],
    ['moneda', null, 'Elegí una moneda de la lista'],
    ['zonaHoraria', 'Marte/Olimpo', 'Elegí una zona horaria de la lista'],
    ['zonaHoraria', '', 'Elegí una zona horaria de la lista'],
    [
      'stockNegativo',
      'SIEMPRE',
      'Elegí qué hacer cuando no hay stock suficiente',
    ],
    ['diasAvisoVencimiento', 0, DIAS_INVALIDOS],
    ['diasAvisoVencimiento', 366, DIAS_INVALIDOS],
    ['diasAvisoVencimiento', 7.5, DIAS_INVALIDOS],
  ])('rechaza %s = %s', async (campo, valor, mensaje) => {
    const res = await como(dueno)
      .patch(RUTA)
      .send({ [campo]: valor })
      .expect(400);
    expect(res.body.message).toContain(mensaje);
    expect(await vigentes(dueno)).toEqual(INICIALES);
  });

  it('sin permiso no se pueden cambiar', async () => {
    const token = await empleado();
    await como(token).get(RUTA).expect(403);
    const res = await como(token)
      .patch(RUTA)
      .send({ moneda: 'USD' })
      .expect(403);
    expect(res.body.codigo).toBe('SIN_PERMISO');
    expect(await vigentes(dueno)).toEqual(INICIALES);
  });

  describe('con precios u operaciones registradas', () => {
    beforeEach(() =>
      prisma.producto.create({
        data: {
          negocioId,
          sku: 'P-00001',
          nombre: 'Yerba',
          unidadMedida: 'UNIDAD',
          precioVenta: 100,
        },
      }),
    );

    it('no deja cambiar la moneda ni guarda el resto', async () => {
      const datos = await como(dueno).get(RUTA).expect(200);
      expect(datos.body.monedaEditable).toBe(false);
      const res = await como(dueno)
        .patch(RUTA)
        .send({ moneda: 'USD', zonaHoraria: 'America/Lima' })
        .expect(409);
      expect(res.body.message).toBe(
        'No se puede cambiar la moneda: ya hay productos con precio u operaciones registradas',
      );
      expect(await vigentes(dueno)).toEqual(INICIALES);
    });

    it('las demás preferencias se siguen pudiendo cambiar', async () => {
      await como(dueno)
        .patch(RUTA)
        .send({ moneda: 'ARS', zonaHoraria: 'America/Lima' })
        .expect(200);
      expect((await vigentes(dueno)).zonaHoraria).toBe('America/Lima');
    });
  });

  // Si falla: hay otra tabla con importes. Si puede tener filas en una empresa sin
  // productos (un gasto, por ejemplo), sumala a EmpresasService.tieneImportes().
  it('los productos son la única tabla con importes que bloquea la moneda', () => {
    const conImportes = Object.keys(Prisma.ModelName).filter((modelo) =>
      /^(Producto|Venta|Compra|Pago|Gasto|Factura|CuentaCorriente)/.test(
        modelo,
      ),
    );
    expect(conImportes).toEqual(['Producto']);
  });
});
