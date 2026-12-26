import { randomUUID } from 'node:crypto';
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

describe('Detalle de producto (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@detalle-productos-e2e.test';
  const SUFIJO = ' detalle-productos-e2e';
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
  const ver = (ruta: string, token = dueno) =>
    servidor().get(`/api${ruta}`).set('Authorization', `Bearer ${token}`);
  const detalle = async (id: string, token = dueno) =>
    (await ver(`/productos/${id}/detalle`, token).expect(200)).body;
  const movimientos = async (id: string, token = dueno) =>
    (await ver(`/productos/${id}/movimientos`, token).expect(200)).body;
  type Producto = {
    id: string;
    variantes: { id: string; variante: string }[];
  };
  const alta = async (datos: object = {}): Promise<Producto> => {
    const { body } = await crear({ ...YERBA, ...datos }).expect(201);
    return body;
  };
  const principal = async () =>
    (
      await prisma.sucursal.findFirstOrThrow({
        where: { negocioId, esPrincipal: true },
      })
    ).id;
  const crearSucursal = async (nombre: string) => {
    const res = await servidor()
      .post('/api/sucursales')
      .set('Authorization', `Bearer ${dueno}`)
      .send({ nombre })
      .expect(201);
    return res.body.id as string;
  };
  const ajustar = async (
    productoId: string,
    datos: { operacion: string; cantidad: number; stockActual: number },
    sucursalId?: string,
  ) =>
    servidor()
      .post('/api/stock/ajustes')
      .set('Authorization', `Bearer ${dueno}`)
      .send({
        sucursalId: sucursalId ?? (await principal()),
        productoId,
        motivo: 'OTRO',
        ...datos,
      })
      .expect(200);
  const fijarStock = (id: string, cantidad: number, sucursalId?: string) =>
    ajustar(id, { operacion: 'FIJAR', cantidad, stockActual: 0 }, sucursalId);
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

  it('muestra los datos, los precios y el stock de cada sucursal', async () => {
    const { body: categoria } = await servidor()
      .post('/api/categorias')
      .set('Authorization', `Bearer ${dueno}`)
      .send({ nombre: 'Almacén' })
      .expect(201);
    const { id } = await alta({
      descripcion: 'De 1 kg',
      codigosBarras: ['INT-1'],
      categoriaId: categoria.id,
      precioCosto: 80,
      alicuotaIva: 21,
    });
    const anexo = await crearSucursal('Anexo');
    await fijarStock(id, 4);
    await fijarStock(id, 2, anexo);
    await prisma.stock.updateMany({
      where: { productoId: id, sucursalId: anexo },
      data: { minimo: 4, maximo: 10 },
    });
    const producto = await detalle(id);
    expect(producto).toMatchObject({
      id,
      sku: 'P-00001',
      nombre: 'Yerba',
      descripcion: 'De 1 kg',
      unidadMedida: 'UNIDAD',
      precioVenta: '100',
      precioCosto: '80',
      margen: '25',
      alicuotaIva: '21',
      activo: true,
      categoria: { nombre: 'Almacén' },
      codigosBarras: ['INT-1'],
      variantes: [],
    });
    expect(producto.stock).toEqual([
      {
        id,
        variante: null,
        total: '6',
        reservado: '0',
        disponible: '6',
        porLlegar: [],
        sucursales: [
          expect.objectContaining({ cantidad: '4', nivel: 'normal' }),
          {
            id: anexo,
            nombre: 'Anexo',
            cantidad: '2',
            reservado: '0',
            disponible: '2',
            minimo: '4',
            maximo: '10',
            reponer: '8',
            nivel: 'critico',
            ubicacion: null,
            lotes: null,
          },
        ],
      },
    ]);
  });

  it('muestra todas las sucursales aunque haya una elegida arriba', async () => {
    const { id } = await alta();
    const anexo = await crearSucursal('Anexo');
    await fijarStock(id, 4);
    await prisma.usuario.update({
      where: { email: `dueno${DOMINIO}` },
      data: { sucursalActivaId: anexo },
    });
    expect((await detalle(id)).stock[0].sucursales).toHaveLength(2);
    expect((await movimientos(id)).total).toBe(1);
  });

  it('sin costo cargado, o en 0, no hay margen; si pierde, es negativo', async () => {
    const { id } = await alta();
    expect(await detalle(id)).toMatchObject({
      precioCosto: null,
      margen: null,
    });
    const gratis = await alta({ precioCosto: 0 });
    expect((await detalle(gratis.id)).margen).toBeNull();
    const pierde = await alta({ precioCosto: 150, aunqueBajoCosto: true });
    expect((await detalle(pierde.id)).margen).toBe('-33.3');
  });

  it('uno inactivo también se puede ver', async () => {
    const { id } = await alta();
    await fijarStock(id, 3);
    await prisma.producto.update({ where: { id }, data: { activo: false } });
    expect(await detalle(id)).toMatchObject({
      activo: false,
      stock: [{ total: '3' }],
    });
    expect((await movimientos(id)).total).toBe(1);
  });

  it('con variantes, cada una con su precio, su margen, su stock y sus movimientos', async () => {
    const { id, variantes } = await alta({
      nombre: 'Remera',
      precioCosto: 50,
      variantes: {
        atributos: ['Talle'],
        combinaciones: [
          { valores: ['M'], codigosBarras: ['INT-M'] },
          { valores: ['L'], precioVenta: 200 },
        ],
      },
    });
    await fijarStock(variantes[1].id, 3);
    const producto = await detalle(id);
    expect(producto.variantes).toMatchObject([
      {
        variante: 'M',
        precioVenta: '100',
        margen: '100',
        codigosBarras: ['INT-M'],
      },
      { variante: 'L', precioVenta: '200', margen: '300' },
    ]);
    expect(producto.stock).toMatchObject([
      { id: variantes[0].id, variante: 'M', total: '0' },
      { id: variantes[1].id, variante: 'L', total: '3' },
    ]);
    expect((await movimientos(id)).movimientos).toMatchObject([
      { variante: 'L', cantidad: '3' },
    ]);
    // Una variante se ve en el producto que la agrupa.
    await ver(`/productos/${variantes[0].id}/detalle`).expect(404);
    await ver(`/productos/${variantes[0].id}/movimientos`).expect(404);
  });

  describe('movimientos', () => {
    it('primero el último, con lo que quedó, el motivo y quién lo hizo', async () => {
      const { id } = await alta();
      const otro = await alta({ nombre: 'Té' });
      await fijarStock(otro.id, 9);
      await fijarStock(id, 5);
      await ajustar(id, { operacion: 'RESTAR', cantidad: 2, stockActual: 5 });
      const { movimientos: lista, ...resto } = await movimientos(id);
      expect(resto).toEqual({ total: 2, pagina: 1, paginas: 1 });
      expect(lista).toEqual([
        {
          id: expect.any(String),
          tipo: 'AJUSTE',
          cantidad: '-2',
          stockResultante: '3',
          bultos: null,
          presentacion: null,
          motivo: 'OTRO',
          observacion: null,
          lotes: [],
          transferenciaId: null,
          recuentoId: null,
          anula: null,
          anulacion: null,
          autor: expect.stringContaining('dueno'),
          creadoEn: expect.any(String),
          variante: null,
          sucursal: expect.any(String),
        },
        expect.objectContaining({ cantidad: '5', stockResultante: '5' }),
      ]);
    });

    it('va por páginas, sin repetir ni saltear ninguno', async () => {
      const { id } = await alta();
      const sucursalId = await principal();
      await prisma.movimientoStock.createMany({
        data: Array.from({ length: 25 }, (_, i) => ({
          negocioId,
          productoId: id,
          sucursalId,
          autor: 'Prueba',
          tipo: 'AJUSTE' as const,
          cantidad: 1,
          stockResultante: i + 1,
          // De a varios en el mismo momento.
          creadoEn: new Date(2026, 0, 1 + Math.floor(i / 5)),
        })),
      });
      const pagina = async (numero: number) =>
        (await ver(`/productos/${id}/movimientos?pagina=${numero}`)).body;
      const [primera, segunda] = [await pagina(1), await pagina(2)];
      expect(primera).toMatchObject({ total: 25, pagina: 1, paginas: 2 });
      const ids = [...primera.movimientos, ...segunda.movimientos].map(
        (m: { id: string }) => m.id,
      );
      expect(new Set(ids).size).toBe(25);
      // Una que no existe muestra la última.
      expect(await pagina(9)).toEqual(segunda);
      await ver(`/productos/${id}/movimientos?pagina=0`).expect(400);
    });
  });

  describe('permisos', () => {
    it('sin el de costos no vienen ni el costo ni el margen', async () => {
      const { id } = await alta({
        precioCosto: 80,
        variantes: {
          atributos: ['Talle'],
          combinaciones: [{ valores: ['M'] }],
        },
      });
      const producto = await detalle(id, await conRol('EMPLEADO'));
      expect(producto.precioVenta).toBe('100');
      expect(JSON.stringify(producto)).not.toMatch(/costo|margen/i);
    });

    it('sin el de stock no vienen ni las cantidades ni los movimientos', async () => {
      const { id } = await alta();
      await fijarStock(id, 5);
      const empleado = await conRol('EMPLEADO');
      await prisma.rolPermiso.deleteMany({
        where: {
          negocioId,
          rol: { clave: 'EMPLEADO' },
          permiso: { codigo: 'stock.ver' },
        },
      });
      expect((await detalle(id, empleado)).stock).toBeNull();
      await ver(`/productos/${id}/movimientos`, empleado).expect(403);
    });

    it('cada uno ve solo el stock y los movimientos de sus sucursales', async () => {
      const { id } = await alta();
      const anexo = await crearSucursal('Anexo');
      await fijarStock(id, 5);
      await fijarStock(id, 2, anexo);
      const encargado = await conRol('ENCARGADO');
      expect((await detalle(id, encargado)).stock).toMatchObject([
        { total: '0', sucursales: [] },
      ]);
      expect((await movimientos(id, encargado)).total).toBe(0);

      const { id: usuarioId } = await prisma.usuario.findUniqueOrThrow({
        where: { email: `encargado${DOMINIO}` },
      });
      await prisma.usuarioSucursal.create({
        data: { usuarioId, sucursalId: anexo, negocioId },
      });
      expect((await detalle(id, encargado)).stock).toMatchObject([
        { total: '2', sucursales: [{ nombre: 'Anexo' }] },
      ]);
      expect((await movimientos(id, encargado)).movimientos).toMatchObject([
        { sucursal: 'Anexo' },
      ]);
    });

    it('uno de otra empresa, o que no existe, responde 404', async () => {
      const { id } = await alta();
      const otro = await registrar('otro');
      await crearEmpresa(otro, 'Otra');
      for (const [producto, token] of [
        [id, otro],
        [randomUUID(), dueno],
        ['no-es-un-id', dueno],
      ]) {
        await ver(`/productos/${producto}/detalle`, token).expect(404);
        await ver(`/productos/${producto}/movimientos`, token).expect(404);
      }
    });
  });
});
