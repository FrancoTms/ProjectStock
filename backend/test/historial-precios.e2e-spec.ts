import { randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import type { ClaveRol } from './../src/permisos/catalogo.js';
import { cargarPlanes } from './../src/planes/cargar-planes.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { registrarPrecios } from './../src/productos/registrar-precios.js';
import { borrarEmpresas } from './borrar-empresas.js';
import { borrarUsuarios } from './borrar-usuarios.js';
import { verificarCorreo } from './verificar-correo.js';

describe('Historial de precios (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@historial-precios-e2e.test';
  const SUFIJO = ' historial-precios-e2e';
  const password = 'Segura123';
  const YERBA = { nombre: 'Yerba', unidadMedida: 'UNIDAD', precioVenta: 100 };

  let dueno: string;
  let negocioId: string;

  type Cambio = {
    id: string;
    origen: string;
    autor: string;
    variante: string | null;
    costoAnterior: string | null;
    costoNuevo: string | null;
    precioAnterior: string;
    precioNuevo: string;
    margenAnterior: string | null;
    margenNuevo: string | null;
    creadoEn: string;
  };
  type Historial = {
    producto: { id: string; nombre: string; conVariantes: boolean };
    cambios: Cambio[];
    total: number;
    pagina: number;
    paginas: number;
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
  const cambiarPlan = (id: string, codigo: string) =>
    prisma.suscripcion.update({
      where: { negocioId: id },
      data: { plan: { connect: { codigo } } },
    });
  const crearEmpresa = async (token: string, nombre: string) => {
    const res = await servidor()
      .post('/api/empresas')
      .set('Authorization', `Bearer ${token}`)
      .send({ nombre: `${nombre}${SUFIJO}`, plan: 'BASICO' })
      .expect(201);
    await cambiarPlan(res.body.id as string, 'COMPLETO');
    return res.body.id as string;
  };
  const conRol = async (clave: ClaveRol, datos: object = {}) => {
    const token = await registrar(clave.toLowerCase());
    const rol = await prisma.rol.findFirstOrThrow({
      where: { negocioId, clave },
    });
    await prisma.usuario.update({
      where: { email: `${clave.toLowerCase()}${DOMINIO}` },
      data: { negocioId, rolId: rol.id, ...datos },
    });
    return token;
  };
  const alta = async (datos: object = {}) => {
    const { body } = await servidor()
      .post('/api/productos')
      .set('Authorization', `Bearer ${dueno}`)
      .send({ ...YERBA, ...datos })
      .expect(201);
    return body as { id: string; variantes: { id: string }[] };
  };
  const intentar = async (id: string, cambios: object, token = dueno) => {
    const { body } = await servidor()
      .get(`/api/productos/${id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    return servidor()
      .patch(`/api/productos/${id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        nombre: body.nombre,
        unidadMedida: body.unidadMedida,
        precioVenta: Number(body.precioVenta),
        actualizadoEn: body.actualizadoEn,
        ...cambios,
      });
  };
  const editar = async (id: string, cambios: object, token = dueno) => {
    const res = await intentar(id, cambios, token);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  };
  const ver = (id: string, filtros: object = {}, token = dueno) =>
    servidor()
      .get(`/api/productos/${id}/precios`)
      .query(filtros)
      .set('Authorization', `Bearer ${token}`);
  const historial = async (id: string, filtros: object = {}) =>
    (await ver(id, filtros).expect(200)).body as Historial;
  const importar = async (csv: string) => {
    const subir = (ruta: string) =>
      servidor()
        .post(`/api/productos/importacion${ruta}`)
        .set('Authorization', `Bearer ${dueno}`)
        .field('existentes', 'actualizar');
    const archivo = Buffer.from(csv);
    const { body } = await subir('/revision')
      .attach('archivo', archivo, 'productos.csv')
      .expect(200);
    await subir('')
      .field('huella', body.huella as string)
      .attach('archivo', archivo, 'productos.csv')
      .expect(200);
  };
  const enFecha = (productoId: string, fechas: string[]) =>
    prisma.historialPrecio.createMany({
      data: fechas.map((creadoEn, i) => ({
        negocioId,
        productoId,
        autor: 'dueno',
        origen: 'MANUAL' as const,
        precioAnterior: i + 1,
        precioNuevo: i + 2,
        creadoEn,
      })),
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
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  it('guarda cada cambio con lo anterior, lo nuevo, el margen y quién lo hizo', async () => {
    const { id } = await alta({ precioCosto: 80 });
    expect(await historial(id)).toEqual({
      producto: { id, nombre: 'Yerba', conVariantes: false },
      cambios: [],
      total: 0,
      pagina: 1,
      paginas: 1,
    });
    await editar(id, { precioVenta: 120 });
    await editar(id, { precioCosto: 100 });

    const { cambios, total } = await historial(id);
    expect(total).toBe(2);
    expect(cambios).toEqual([
      {
        id: expect.any(String),
        origen: 'MANUAL',
        autor: 'dueno',
        variante: null,
        costoAnterior: '80',
        costoNuevo: '100',
        precioAnterior: '120',
        precioNuevo: '120',
        margenAnterior: '50',
        margenNuevo: '20',
        creadoEn: expect.any(String),
      },
      expect.objectContaining({
        costoAnterior: '80',
        costoNuevo: '80',
        precioAnterior: '100',
        precioNuevo: '120',
        margenAnterior: '25',
        margenNuevo: '50',
      }),
    ]);
  });

  it('cargar o borrar el costo también es un cambio', async () => {
    const { id } = await alta();
    await editar(id, { precioCosto: 50 });
    await editar(id, { precioCosto: null });
    expect((await historial(id)).cambios).toMatchObject([
      { costoAnterior: '50', costoNuevo: null, margenNuevo: null },
      { costoAnterior: null, costoNuevo: '50', margenAnterior: null },
    ]);
  });

  it('sin cambiar los importes, o si se rechaza, no guarda nada', async () => {
    const { id } = await alta({ precioCosto: 80 });
    await editar(id, { nombre: 'Yerba 1 kg', precioCosto: 80 });
    expect((await intentar(id, { precioVenta: 70 })).status).toBe(409);
    expect((await historial(id)).total).toBe(0);
  });

  it('si la operación se deshace, el historial también', async () => {
    const { id } = await alta();
    await expect(
      prisma.deEmpresa(negocioId).$transaction(async (tx) => {
        await registrarPrecios(tx, negocioId, {
          origen: 'MASIVO',
          usuarioId: null,
          cambios: [
            {
              productoId: id,
              antes: { precioVenta: 100, precioCosto: null },
              despues: { precioVenta: 110, precioCosto: null },
            },
          ],
        });
        throw new Error('falló');
      }),
    ).rejects.toThrow('falló');
    expect((await historial(id)).total).toBe(0);
  });

  it('una importación guarda solo los que cambiaron, con su origen', async () => {
    const yerba = await alta({ sku: 'Y1', precioCosto: 80 });
    const azucar = await alta({ nombre: 'Azúcar', sku: 'A1' });
    await importar(
      [
        'Nombre;Unidad de medida;Precio de venta;SKU;Costo',
        'Yerba;unidad;130;Y1;',
        'Azúcar común;unidad;100;A1;',
        'Fideos;unidad;50;F1;30',
      ].join('\n'),
    );
    expect((await historial(yerba.id)).cambios).toMatchObject([
      {
        origen: 'IMPORTACION',
        autor: 'dueno',
        // Vacío en el archivo: queda el que tenía.
        costoAnterior: '80',
        costoNuevo: '80',
        precioAnterior: '100',
        precioNuevo: '130',
      },
    ]);
    expect((await historial(azucar.id)).total).toBe(0);
    // El alta no es un cambio.
    expect(await prisma.historialPrecio.count({ where: { negocioId } })).toBe(
      1,
    );
  });

  it('con variantes, el cambio general va una vez y el propio, en cada una', async () => {
    const { id, variantes } = await alta({
      nombre: 'Remera',
      precioCosto: 50,
      variantes: {
        atributos: ['Talle'],
        combinaciones: [
          { valores: ['M'] },
          { valores: ['L'], precioVenta: 200 },
        ],
      },
    });
    const [{ id: m }, { id: l }] = variantes;
    // M sigue al producto; L cambia el suyo.
    await editar(id, {
      precioVenta: 120,
      variantes: [{ id: m }, { id: l, precioVenta: 220 }],
    });
    expect((await historial(id)).cambios).toMatchObject([
      { variante: null, precioAnterior: '100', precioNuevo: '120' },
      { variante: 'L', precioAnterior: '200', precioNuevo: '220' },
    ]);
    // Deja de tener uno propio: pasa a valer lo del producto.
    await editar(id, {
      variantes: [{ id: m }, { id: l, precioVenta: null }],
    });
    const { cambios, total } = await historial(id);
    expect(total).toBe(3);
    expect(cambios[0]).toMatchObject({
      variante: 'L',
      precioAnterior: '220',
      precioNuevo: '120',
      margenNuevo: '140',
    });
    // Se ve en el producto que las agrupa.
    await ver(l).expect(404);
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
      (await historial(id, filtros)).cambios.map((c) => c.creadoEn);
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
    expect(await fechas({ desde: '', hasta: '' })).toHaveLength(4);
    for (const filtro of [
      { desde: '2026-02-30' },
      { hasta: 'ayer' },
      { pagina: 0 },
    ]) {
      await ver(id, filtro).expect(400);
    }
  });

  it('va de a páginas; si se pide una de más, muestra la última', async () => {
    const { id } = await alta();
    await enFecha(
      id,
      Array.from({ length: 21 }, (_, i) =>
        new Date(Date.UTC(2026, 0, i + 1, 12)).toISOString(),
      ),
    );
    expect(await historial(id)).toMatchObject({ total: 21, paginas: 2 });
    const ultima = await historial(id, { pagina: 9 });
    expect(ultima).toMatchObject({ pagina: 2 });
    expect(ultima.cambios).toHaveLength(1);
  });

  it('la cuenta compartida figura como "Empleado"', async () => {
    const { id } = await alta();
    const token = await conRol('ENCARGADO', { esCompartida: true });
    await editar(id, { precioVenta: 110 }, token);
    expect((await historial(id)).cambios).toMatchObject([
      { autor: 'Empleado' },
    ]);
  });

  it('hace falta ver los costos; otra empresa no lo encuentra', async () => {
    const { id } = await alta();
    await editar(id, { precioVenta: 110 });
    await ver(id, {}, await conRol('ENCARGADO')).expect(200);
    const { body } = await ver(id, {}, await conRol('EMPLEADO')).expect(403);
    expect(body.permiso).toBe('costos.ver');

    const otro = await registrar('otro');
    await crearEmpresa(otro, 'Kiosco');
    await ver(id, {}, otro).expect(404);
    await ver(randomUUID()).expect(404);
    await ver('no-es-un-id').expect(404);
    await servidor().get(`/api/productos/${id}/precios`).expect(401);
  });

  it('en Básico se guarda igual, y se ve al pasar a Intermedio', async () => {
    const { id } = await alta();
    await cambiarPlan(negocioId, 'BASICO');
    await editar(id, { precioVenta: 110 });
    const { body } = await ver(id).expect(403);
    expect(body).toMatchObject({
      codigo: 'FUNCION_NO_INCLUIDA',
      planRequerido: { codigo: 'INTERMEDIO' },
    });
    await cambiarPlan(negocioId, 'INTERMEDIO');
    expect((await historial(id)).total).toBe(1);
  });

  it('no hay forma de editarlo ni de eliminarlo', async () => {
    const { id } = await alta();
    await editar(id, { precioVenta: 110 });
    const [{ id: cambio }] = (await historial(id)).cambios;
    for (const metodo of ['put', 'patch', 'delete', 'post'] as const) {
      for (const ruta of ['', `/${cambio}`]) {
        await servidor()
          [metodo](`/api/productos/${id}/precios${ruta}`)
          .set('Authorization', `Bearer ${dueno}`)
          .send({ precioNuevo: 5 })
          .expect(404);
      }
    }
    const db = prisma.deEmpresa(negocioId);
    const where = { id: cambio };
    await expect(
      db.historialPrecio.update({ where, data: { precioNuevo: 5 } }),
    ).rejects.toThrow('no se modifican');
    await expect(db.historialPrecio.delete({ where })).rejects.toThrow(
      'no se modifican',
    );
    expect((await historial(id)).total).toBe(1);
  });
});
