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

describe('Baja y reactivación de productos (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@estado-productos-e2e.test';
  const SUFIJO = ' estado-productos-e2e';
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
  const cambiar = (id: string, datos: object, token = dueno) =>
    servidor()
      .patch(`/api/productos/${id}/estado`)
      .set('Authorization', `Bearer ${token}`)
      .send(datos);
  const desactivar = (id: string, token = dueno) =>
    cambiar(id, { activo: false }, token);
  const reactivar = (id: string) => cambiar(id, { activo: true });
  type Producto = {
    id: string;
    actualizadoEn: string;
    variantes: { id: string; variante: string }[];
  };
  const abrir = async (id: string) =>
    (await ver(`/productos/${id}`).expect(200)).body;
  const alta = async (datos: object = {}): Promise<Producto> => {
    const { body } = await crear({ ...YERBA, ...datos }).expect(201);
    return abrir(body.id);
  };
  const conTalles = (...combinaciones: object[]) =>
    alta({
      nombre: 'Remera',
      variantes: { atributos: ['Talle'], combinaciones },
    });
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
  const fijarStock = async (
    productoId: string,
    cantidad: number,
    sucursalId?: string,
  ) =>
    servidor()
      .post('/api/stock/ajustes')
      .set('Authorization', `Bearer ${dueno}`)
      .send({
        sucursalId: sucursalId ?? (await principal()),
        productoId,
        operacion: 'FIJAR',
        cantidad,
        motivo: 'OTRO',
        stockActual: 0,
      });
  const nombres = async (ruta: string) =>
    (await ver(ruta).expect(200)).body.productos.map(
      (p: { nombre: string }) => p.nombre,
    );
  const registros = () =>
    prisma.auditoria.findMany({
      where: {
        negocioId,
        accion: { in: ['producto.desactivar', 'producto.reactivar'] },
      },
      orderBy: { creadoEn: 'asc' },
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

  it('desactivado sale de las búsquedas habituales, y reactivado vuelve', async () => {
    const { id } = await alta();
    const { body } = await desactivar(id).expect(200);
    expect(body).toEqual({ id, nombre: 'Yerba', activo: false });
    for (const ruta of [
      '/productos',
      '/productos?buscar=yerba',
      '/stock',
      '/stock/critico',
      `/stock/carga-inicial?sucursalId=${await principal()}`,
    ]) {
      expect(await nombres(ruta)).toEqual([]);
    }
    expect(await nombres('/productos?estado=inactivos')).toEqual(['Yerba']);
    expect(await nombres('/productos?estado=todos')).toEqual(['Yerba']);

    await reactivar(id).expect(200);
    expect(await nombres('/productos')).toEqual(['Yerba']);
    expect(await nombres('/stock')).toEqual(['Yerba']);
    expect(await nombres('/productos?estado=inactivos')).toEqual([]);
  });

  describe('con stock', () => {
    it('lo advierte, y al confirmar conserva la cantidad y los movimientos', async () => {
      const { id } = await alta();
      await fijarStock(id, 5).then((r) => expect(r.status).toBe(200));
      const guardado = async () => ({
        stock: await prisma.stock.findMany({ where: { productoId: id } }),
        movimientos: await prisma.movimientoStock.findMany({
          where: { productoId: id },
        }),
      });
      const antes = await guardado();
      expect(antes.movimientos).toHaveLength(1);

      const res = await desactivar(id).expect(409);
      expect(res.body.codigo).toBe('PRODUCTO_CON_STOCK');
      expect(await abrir(id)).toMatchObject({ activo: true });

      await cambiar(id, { activo: false, aunqueTengaStock: true }).expect(200);
      expect(await guardado()).toEqual(antes);
      // Inactivo no se mueve; al reactivarlo sigue con lo que tenía.
      await fijarStock(id, 1).then((r) => expect(r.status).toBe(404));
      await reactivar(id).expect(200);
      expect(await guardado()).toEqual(antes);
    });

    it('muestra cuánto queda en cada sucursal, primero la principal', async () => {
      const { id } = await alta({ unidadMedida: 'KG' });
      const anexo = await crearSucursal('Anexo');
      await crearSucursal('Vacía');
      await fijarStock(id, 2.5, anexo);
      await fijarStock(id, 4);
      const { body } = await ver(`/productos/${id}/stock-restante`).expect(200);
      expect(body).toEqual({
        sucursales: [
          expect.objectContaining({ cantidad: '4', variantes: [] }),
          { id: anexo, nombre: 'Anexo', cantidad: '2.5', variantes: [] },
        ],
        enOtras: false,
      });
    });

    it('uno en negativo también se advierte', async () => {
      const { id } = await alta();
      await prisma.stock.updateMany({
        where: { productoId: id },
        data: { cantidad: -2 },
      });
      await desactivar(id).expect(409);
      const { body } = await ver(`/productos/${id}/stock-restante`);
      expect(body.sucursales).toMatchObject([{ cantidad: '-2' }]);
    });

    it('a quien no ve una sucursal le dice que hay más, sin la cantidad', async () => {
      const { id } = await alta();
      await fijarStock(id, 4);
      const encargado = await conRol('ENCARGADO');
      const ruta = `/productos/${id}/stock-restante`;
      await ver(ruta, encargado).expect(403);
      const { id: rolId } = await prisma.rol.findFirstOrThrow({
        where: { negocioId, clave: 'ENCARGADO' },
      });
      const { id: permisoId } = await prisma.permiso.findUniqueOrThrow({
        where: { codigo: 'productos.desactivar' },
      });
      await prisma.rolPermiso.create({ data: { rolId, permisoId, negocioId } });
      const { body } = await ver(ruta, encargado).expect(200);
      expect(body).toEqual({ sucursales: [], enOtras: true });
    });

    it('a la vez que un movimiento, nunca se desactiva sin advertirlo', async () => {
      for (let i = 0; i < 5; i++) {
        const { id } = await alta({ sku: `R-${i}` });
        const [baja, movimiento] = await Promise.all([
          desactivar(id),
          fijarStock(id, 5),
        ]);
        expect([
          [200, 404],
          [409, 200],
        ]).toContainEqual([baja.status, movimiento.status]);
      }
    });

    it('la sucursal dice si lo que le queda es de productos inactivos', async () => {
      const anexo = await crearSucursal('Anexo');
      const { id } = await alta();
      await fijarStock(id, 5, anexo);
      await cambiar(id, { activo: false, aunqueTengaStock: true }).expect(200);
      const cerrar = () =>
        servidor()
          .patch(`/api/sucursales/${anexo}/estado`)
          .set('Authorization', `Bearer ${dueno}`)
          .send({ activa: false })
          .expect(409);
      expect((await cerrar()).body.message).toBe(
        'No se puede desactivar la sucursal: todavía tiene stock de productos inactivos',
      );
      const otro = await alta({ nombre: 'Té' });
      await fijarStock(otro.id, 1, anexo);
      expect((await cerrar()).body.message).toBe(
        'No se puede desactivar la sucursal: todavía tiene stock',
      );
    });
  });

  describe('variantes', () => {
    it('cambian junto con el producto, y se advierte el stock de cada una', async () => {
      const { id, variantes } = await conTalles(
        { valores: ['M'] },
        { valores: ['L'] },
        { valores: ['XL'] },
      );
      await fijarStock(variantes[0].id, 3);
      await fijarStock(variantes[2].id, 1);
      const { body } = await ver(`/productos/${id}/stock-restante`);
      expect(body.sucursales).toMatchObject([
        {
          cantidad: '4',
          variantes: [
            { variante: 'M', cantidad: '3' },
            { variante: 'XL', cantidad: '1' },
          ],
        },
      ]);
      await desactivar(id).expect(409);
      const activos = () =>
        prisma.producto.count({ where: { negocioId, activo: true } });
      await cambiar(id, { activo: false, aunqueTengaStock: true }).expect(200);
      expect(await activos()).toBe(0);
      expect(await nombres('/stock')).toEqual([]);
      await reactivar(id).expect(200);
      expect(await activos()).toBe(4);
    });

    it('no se desactivan por separado', async () => {
      const { variantes } = await conTalles({ valores: ['M'] });
      await desactivar(variantes[0].id).expect(404);
      await ver(`/productos/${variantes[0].id}/stock-restante`).expect(404);
    });
  });

  describe('al reactivar, su código de barras', () => {
    it('no puede estar en otro activo, y dice en cuál está', async () => {
      const { id } = await conTalles({ valores: ['M'], codigosBarras: ['1'] });
      await desactivar(id).expect(200);
      const te = await alta({ nombre: 'Té', sku: 'TE', codigosBarras: ['1'] });
      const res = await reactivar(id).expect(409);
      expect(res.body.codigo).toBe('CODIGO_BARRAS_REPETIDO');
      expect(res.body.message).toContain(
        'su código de barras 1 ahora lo usa "Té" (SKU TE)',
      );
      expect(await abrir(id)).toMatchObject({ activo: false });
      await desactivar(te.id).expect(200);
      await reactivar(id).expect(200);
    });

    it('de dos con el mismo código, a la vez entra uno solo', async () => {
      const a = await alta({ codigosBarras: ['1'] });
      await desactivar(a.id).expect(200);
      const b = await alta({ codigosBarras: ['1'] });
      await desactivar(b.id).expect(200);
      const res = await Promise.all([reactivar(a.id), reactivar(b.id)]);
      expect(res.map((r) => r.status).sort((x, y) => x - y)).toEqual([
        200, 409,
      ]);
    });
  });

  it('a quien lo estaba editando se le avisa', async () => {
    const { id, actualizadoEn } = await alta();
    await desactivar(id).expect(200);
    const res = await servidor()
      .patch(`/api/productos/${id}`)
      .set('Authorization', `Bearer ${dueno}`)
      .send({ ...YERBA, actualizadoEn })
      .expect(409);
    expect(res.body.codigo).toBe('PRODUCTO_CAMBIO');
  });

  it('queda en el registro de actividad, una sola vez', async () => {
    const { id } = await alta();
    await desactivar(id).expect(200);
    const { actualizadoEn } = await abrir(id);
    await desactivar(id).expect(200);
    expect((await abrir(id)).actualizadoEn).toBe(actualizadoEn);
    await reactivar(id).expect(200);
    expect(await registros()).toMatchObject([
      {
        accion: 'producto.desactivar',
        entidad: 'Yerba',
        entidadId: id,
        cambios: [{ campo: 'activo', antes: true, despues: false }],
      },
      {
        accion: 'producto.reactivar',
        cambios: [{ campo: 'activo', antes: false, despues: true }],
      },
    ]);
  });

  it('puede el Administrador; el Encargado y el Empleado, no', async () => {
    const { id } = await alta();
    await desactivar(id, await conRol('EMPLEADO')).expect(403);
    await desactivar(id, await conRol('ENCARGADO')).expect(403);
    await desactivar(id, await conRol('ADMINISTRADOR')).expect(200);
  });

  it('valida los datos y no encuentra los de otra empresa', async () => {
    const { id } = await alta();
    const res = await cambiar(id, { activo: 'no' }).expect(400);
    expect(res.body.message).toContain('Indicá si el producto queda activo');
    const otro = await registrar('otro');
    await crearEmpresa(otro, 'Kiosco');
    await desactivar(id, otro).expect(404);
    await ver(`/productos/${id}/stock-restante`, otro).expect(404);
    await desactivar(randomUUID()).expect(404);
    await desactivar('x').expect(404);
    expect(await abrir(id)).toMatchObject({ activo: true });
  });

  it('nunca se borra: ni por la API ni desde el código', async () => {
    const { id } = await alta();
    await servidor()
      .delete(`/api/productos/${id}`)
      .set('Authorization', `Bearer ${dueno}`)
      .expect(404);
    const db = prisma.deEmpresa(negocioId);
    await expect(db.producto.delete({ where: { id } })).rejects.toThrow(
      'se desactiva, no se borra',
    );
    await expect(db.producto.deleteMany()).rejects.toThrow(
      'se desactiva, no se borra',
    );
  });
});
