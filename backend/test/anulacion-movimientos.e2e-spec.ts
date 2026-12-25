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

describe('Anulación de movimientos (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@anulacion-e2e.test';
  const SUFIJO = ' anulacion-e2e';
  const password = 'Segura123';

  let dueno: string;
  let negocioId: string;
  let central: string;

  const servidor = () => request(app.getHttpServer());
  // Con ese stock en la sucursal central.
  const crear = async (nombre: string, stock: number, datos: object = {}) => {
    const res = await servidor()
      .post('/api/productos')
      .set('Authorization', `Bearer ${dueno}`)
      .send({ nombre, unidadMedida: 'UNIDAD', precioVenta: 100, ...datos })
      .expect(201);
    const { id } = res.body as { id: string };
    if (stock) await sumar(id, stock);
    return id;
  };
  const sumar = (productoId: string, cantidad: number, sucursalId = central) =>
    servidor()
      .post('/api/stock/carga-inicial')
      .set('Authorization', `Bearer ${dueno}`)
      .send({ sucursalId, productos: [{ productoId, cantidad }] })
      .expect(204);
  const enviar = (ruta: string, datos: object, token = dueno) =>
    servidor()
      .post(`/api/stock${ruta}`)
      .set('Authorization', `Bearer ${token}`)
      .send(datos);
  const ver = async (ruta: string, filtros: object = {}) =>
    (
      await servidor()
        .get(`/api${ruta}`)
        .query(filtros)
        .set('Authorization', `Bearer ${dueno}`)
        .expect(200)
    ).body;
  const ultimo = async (productoId: string) =>
    (
      await prisma.movimientoStock.findFirstOrThrow({
        where: { productoId },
        orderBy: { creadoEn: 'desc' },
      })
    ).id;
  // Devuelven el id del movimiento.
  const ajustar = async (
    productoId: string,
    operacion: 'SUMAR' | 'RESTAR',
    cantidad: number,
    sucursalId = central,
  ) => {
    await enviar('/ajustes', {
      sucursalId,
      productoId,
      operacion,
      cantidad,
      stockActual: await stockDe(productoId, sucursalId),
      motivo: 'ERROR_DE_CARGA',
    }).expect(200);
    return ultimo(productoId);
  };
  const perder = async (productoId: string, cantidad: number) => {
    await enviar('/mermas', {
      sucursalId: central,
      tipo: 'ROTURA',
      productos: [{ productoId, cantidad }],
    }).expect(204);
    return ultimo(productoId);
  };
  const anular = (
    id: string,
    token = dueno,
    motivo: unknown = 'Me equivoqué',
  ) => enviar(`/movimientos/${id}/anulacion`, { motivo }, token);
  const stockDe = async (productoId: string, sucursalId = central) => {
    const { cantidad } = await prisma.stock.findUniqueOrThrow({
      where: { productoId_sucursalId: { productoId, sucursalId } },
    });
    return Number(cantidad);
  };
  const crearSucursal = async (nombre: string) => {
    const res = await servidor()
      .post('/api/sucursales')
      .set('Authorization', `Bearer ${dueno}`)
      .send({ nombre })
      .expect(201);
    return res.body.id as string;
  };
  const ingresar = async (nombre: string) => {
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
  const cambiarPlan = (codigo: string) =>
    prisma.suscripcion.update({
      where: { negocioId },
      data: { plan: { connect: { codigo } } },
    });
  const conRol = async (clave: ClaveRol, sucursalIds: string[]) => {
    const token = await ingresar(clave.toLowerCase());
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
    return { token, rolId: rol.id };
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
    dueno = await ingresar('dueno');
    negocioId = await crearEmpresa(dueno, 'Almacén');
    await cambiarPlan('COMPLETO');
    ({ id: central } = await prisma.sucursal.findFirstOrThrow({
      where: { negocioId },
    }));
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  it('crea el movimiento inverso, vinculado, y los dos quedan en el historial', async () => {
    const yerba = await crear('Yerba', 10);
    const ajuste = await ajustar(yerba, 'SUMAR', 5);
    const res = await anular(ajuste, dueno, '  Era otro producto ');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ stock: '10', enNegativo: false });
    expect(await stockDe(yerba)).toBe(10);

    const { movimientos } = await ver('/stock/movimientos');
    expect(movimientos).toHaveLength(3);
    expect(movimientos[0]).toMatchObject({
      tipo: 'ANULACION',
      cantidad: '-5',
      stockResultante: '10',
      motivo: null,
      observacion: 'Era otro producto',
      autor: 'dueno',
      anula: {
        tipo: 'AJUSTE',
        motivo: 'ERROR_DE_CARGA',
        creadoEn: movimientos[1].creadoEn,
      },
      anulacion: null,
      sePuedeAnular: false,
    });
    // El original no cambia.
    expect(movimientos[1]).toMatchObject({
      id: ajuste,
      cantidad: '5',
      stockResultante: '15',
      anula: null,
      anulacion: { autor: 'dueno', creadoEn: movimientos[0].creadoEn },
      sePuedeAnular: false,
    });
    expect((await ver('/stock/movimientos', { tipo: 'ANULACION' })).total).toBe(
      1,
    );
    // También en el detalle del producto.
    const detalle = await ver(`/productos/${yerba}/movimientos`);
    expect(detalle.movimientos).toMatchObject([
      { anula: { tipo: 'AJUSTE' }, anulacion: null },
      { anula: null, anulacion: { autor: 'dueno' } },
      { anula: null, anulacion: null },
    ]);
  });

  it('una merma anulada devuelve el stock y no suma en los totales', async () => {
    const yerba = await crear('Yerba', 10, { precioCosto: 60 });
    const merma = await perder(yerba, 3);
    await perder(yerba, 1);
    await anular(merma).expect(200);
    expect(await stockDe(yerba)).toBe(9);
    const { total } = await ver('/stock/mermas');
    expect(total).toEqual({
      cantidades: [{ unidadMedida: 'UNIDAD', cantidad: '1' }],
      importe: '60',
      sinCosto: 0,
    });
  });

  it('se puede en el plan Básico, también una merma de antes de bajar de plan', async () => {
    const yerba = await crear('Yerba', 10);
    const merma = await perder(yerba, 3);
    await cambiarPlan('BASICO');
    await anular(merma).expect(200);
    await anular(await ajustar(yerba, 'RESTAR', 2)).expect(200);
    expect(await stockDe(yerba)).toBe(10);
  });

  it('no se puede anular dos veces, tampoco a la vez, ni anular una anulación', async () => {
    const yerba = await crear('Yerba', 10);
    const ajuste = await ajustar(yerba, 'RESTAR', 4);
    const respuestas = await Promise.all([1, 2, 3].map(() => anular(ajuste)));
    expect(respuestas.map((r) => r.status).toSorted((a, b) => a - b)).toEqual([
      200, 409, 409,
    ]);
    expect((await anular(ajuste)).body).toMatchObject({
      codigo: 'MOVIMIENTO_ANULADO',
      message: 'Este movimiento ya se anuló',
    });
    const anulacion = await prisma.movimientoStock.findFirstOrThrow({
      where: { anulaId: ajuste },
    });
    const res = await anular(anulacion.id);
    expect(res.status).toBe(409);
    expect(res.body.message).toContain('Una anulación no se puede anular');
    expect(await stockDe(yerba)).toBe(10);
  });

  it('los que no se cargaron a mano se rechazan', async () => {
    const yerba = await crear('Yerba', 10);
    const inicial = await ultimo(yerba);
    expect((await anular(inicial)).body.message).toContain('carga inicial');

    const norte = await crearSucursal('Norte');
    await enviar('/transferencias', {
      origenId: central,
      destinoId: norte,
      productos: [{ productoId: yerba, cantidad: 1 }],
    }).expect(201);
    const enviada = await anular(await ultimo(yerba));
    expect(enviada.status).toBe(409);
    expect(enviada.body.message).toContain('desde la operación');

    const recuento = await prisma.recuento.create({
      data: {
        negocioId,
        sucursalId: central,
        estado: 'APROBADO',
        alcance: 'TOTAL',
        iniciadoPor: 'dueno',
      },
    });
    const { id } = await prisma.movimientoStock.create({
      data: {
        negocioId,
        productoId: yerba,
        sucursalId: central,
        recuentoId: recuento.id,
        autor: 'dueno',
        tipo: 'AJUSTE',
        motivo: 'DIFERENCIA_DE_RECUENTO',
        cantidad: 1,
        stockResultante: 10,
      },
    });
    const deRecuento = await anular(id);
    expect(deRecuento.status).toBe(409);
    expect(deRecuento.body.message).toContain('recuento aprobado');
    const { movimientos } = await ver('/stock/movimientos');
    expect(
      (movimientos as { sePuedeAnular: boolean }[]).some(
        (m) => m.sePuedeAnular,
      ),
    ).toBe(false);
    expect(await stockDe(yerba)).toBe(9);
  });

  it('respeta la regla de stock negativo', async () => {
    const yerba = await crear('Yerba', 0);
    const ajuste = await ajustar(yerba, 'SUMAR', 5);
    await ajustar(yerba, 'RESTAR', 3);
    const res = await anular(ajuste);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      codigo: 'STOCK_INSUFICIENTE',
      message: expect.stringContaining('Yerba (hay 2)'),
    });
    expect(await stockDe(yerba)).toBe(2);
    await prisma.negocio.update({
      where: { id: negocioId },
      data: { stockNegativo: 'PERMITIR_CON_AVISO' },
    });
    expect((await anular(ajuste).expect(200)).body).toEqual({
      stock: '-3',
      enNegativo: true,
    });
  });

  it('exige el motivo y que el producto esté activo', async () => {
    const yerba = await crear('Yerba', 10);
    const ajuste = await ajustar(yerba, 'RESTAR', 4);
    for (const motivo of [undefined, null, '   ', 5, 'x'.repeat(301)]) {
      await enviar(`/movimientos/${ajuste}/anulacion`, { motivo }).expect(400);
    }
    await prisma.producto.update({
      where: { id: yerba },
      data: { activo: false },
    });
    const res = await anular(ajuste);
    expect(res.status).toBe(409);
    expect(res.body.message).toContain('hay que reactivarlo');
    expect(await stockDe(yerba)).toBe(6);
  });

  it('solo en sus sucursales, con permiso y en su empresa', async () => {
    const norte = await crearSucursal('Norte');
    const yerba = await crear('Yerba', 10);
    const enCentral = await ajustar(yerba, 'SUMAR', 1);
    const enNorte = await ajustar(yerba, 'SUMAR', 1, norte);
    const { token, rolId } = await conRol('ENCARGADO', [norte]);
    await anular(enCentral, token).expect(403);
    await anular(enNorte, token).expect(200);
    await prisma.rolPermiso.deleteMany({
      where: { rolId, permiso: { codigo: 'stock.ajustar' } },
    });
    const otroMas = await ajustar(yerba, 'SUMAR', 1, norte);
    expect((await anular(otroMas, token)).body.codigo).toBe('SIN_PERMISO');

    const otro = await ingresar('otro');
    await crearEmpresa(otro, 'Otra');
    await anular(enCentral, otro).expect(404);
    await anular(randomUUID()).expect(404);
    expect(await stockDe(yerba)).toBe(11);
  });

  it('queda en el registro de actividad', async () => {
    const yerba = await crear('Yerba', 10);
    await anular(await perder(yerba, 3)).expect(200);
    const registro = await prisma.auditoria.findFirstOrThrow({
      where: { negocioId, accion: 'stock.anular_movimiento' },
    });
    const { nombre } = await prisma.sucursal.findUniqueOrThrow({
      where: { id: central },
    });
    expect(registro).toMatchObject({ entidad: 'Yerba', entidadId: yerba });
    expect(registro.cambios).toEqual([
      { campo: 'sucursales', antes: null, despues: [nombre] },
      {
        campo: 'movimientoAnulado',
        antes: null,
        despues: 'Merma: rotura (-3 unidades)',
      },
      { campo: 'stock', antes: 7, despues: 10 },
      { campo: 'observacion', antes: null, despues: 'Me equivoqué' },
    ]);
  });
});
