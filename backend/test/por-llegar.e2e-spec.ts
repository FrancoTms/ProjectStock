import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import type { ClaveRol } from './../src/permisos/catalogo.js';
import { cargarPlanes } from './../src/planes/cargar-planes.js';
import { fechaLocal, sumarDias } from './../src/planes/vencimiento.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { borrarEmpresas } from './borrar-empresas.js';
import { borrarUsuarios } from './borrar-usuarios.js';
import { verificarCorreo } from './verificar-correo.js';

describe('Productos por llegar (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@por-llegar-e2e.test';
  const SUFIJO = ' por-llegar-e2e';
  const password = 'Segura123';
  const RUTA = '/stock/transferencias';

  // En la zona horaria de la empresa: "2027-01-31".
  const dia = (sumar: number) =>
    sumarDias(fechaLocal(new Date(), 'America/Argentina/Buenos_Aires'), sumar);

  let dueno: string;
  let negocioId: string;
  let central: string;
  let norte: string;

  const servidor = () => request(app.getHttpServer());
  const crear = async (nombre: string, datos: object = {}) => {
    const res = await servidor()
      .post('/api/productos')
      .set('Authorization', `Bearer ${dueno}`)
      .send({ nombre, unidadMedida: 'UNIDAD', precioVenta: 100, ...datos })
      .expect(201);
    return res.body as { id: string; variantes: { id: string }[] };
  };
  const como = (token: string) => ({
    get: (url: string) =>
      servidor().get(`/api${url}`).set('Authorization', `Bearer ${token}`),
    post: (url: string, datos: object = {}) =>
      servidor()
        .post(`/api${url}`)
        .set('Authorization', `Bearer ${token}`)
        .send(datos),
    put: (url: string, datos: object = {}) =>
      servidor()
        .put(`/api${url}`)
        .set('Authorization', `Bearer ${token}`)
        .send(datos),
  });
  // Con lo que hay en el Centro para enviar.
  const conStock = async (
    nombre: string,
    cantidad: number,
    datos: object = {},
  ) => {
    const { id } = await crear(nombre, datos);
    await como(dueno)
      .post('/stock/carga-inicial', {
        sucursalId: central,
        productos: [{ productoId: id, cantidad }],
      })
      .expect(204);
    return id;
  };
  const enviar = (
    productos: Record<string, number>,
    {
      token = dueno,
      ...datos
    }: { token?: string; [campo: string]: unknown } = {},
  ) =>
    como(token).post(RUTA, {
      origenId: central,
      destinoId: norte,
      productos: Object.entries(productos).map(([productoId, cantidad]) => ({
        productoId,
        cantidad,
      })),
      ...datos,
    });
  const enviada = async (
    productos: Record<string, number>,
    datos: Record<string, unknown> = {},
  ) => (await enviar(productos, datos).expect(201)).body.id as string;
  const recibir = (id: string, token = dueno) =>
    como(token).post(`${RUTA}/${id}/recepcion`);
  // Cada diferencia: [producto, cuánto llegó, motivo, qué se hace con lo que falta].
  const recibirCon = (
    id: string,
    diferencias: [string, number, string?, string?][],
    { token = dueno, ...datos }: { token?: string; observacion?: string } = {},
  ) =>
    como(token).post(`${RUTA}/${id}/recepcion`, {
      diferencias: diferencias.map(
        ([productoId, recibida, motivo = 'ROTURA', destino = 'MERMA']) => ({
          productoId,
          recibida,
          motivo,
          destino,
        }),
      ),
      ...datos,
    });
  const cambiarFecha = (
    id: string,
    fechaEstimada: string | null,
    token = dueno,
  ) => como(token).put(`${RUTA}/${id}/fecha-estimada`, { fechaEstimada });
  // Ya enviada, pasó el día en que se la esperaba.
  const atrasar = (id: string, dias: number) =>
    prisma.transferencia.update({
      where: { id },
      data: { fechaEstimada: new Date(`${dia(-dias)}T00:00:00Z`) },
    });
  const porLlegar = async (token = dueno, filtros = '') =>
    (await como(token).get(`/stock/por-llegar${filtros}`).expect(200)).body as {
      entregas: {
        producto: { id: string; nombre: string; variante: string | null };
        cantidad: string;
        sucursal: string;
        fechaEstimada: string | null;
        atrasada: boolean;
      }[];
      total: number;
      atrasadas: number;
    };
  const enInventario = async (nombre: string, token = dueno) =>
    (await como(token).get(`/stock?buscar=${nombre}`).expect(200)).body
      .productos[0];
  const elegir = (sucursalId: string | null, token = dueno) =>
    como(token).put('/sucursales/activa', { sucursalId }).expect(200);
  const cancelar = (id: string, token = dueno) =>
    como(token).post(`${RUTA}/${id}/cancelacion`);
  const mensajes = async (token: string) =>
    (
      (await como(token).get('/avisos').expect(200)).body.avisos as {
        mensaje: string;
      }[]
    ).map((a) => a.mensaje);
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
    await prisma.sucursal.update({
      where: { id: central },
      data: { nombre: 'Centro' },
    });
    norte = await crearSucursal('Norte');
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  it('lo que está en camino se ve aparte del stock del destino, con su fecha', async () => {
    const yerba = await conStock('Yerba', 10);
    const id = await enviada({ [yerba]: 4 }, { fechaEstimada: dia(2) });
    const resumen = {
      cantidad: '4',
      entregas: 1,
      fechaEstimada: dia(2),
      atrasada: false,
    };

    const inventario = await enInventario('Yerba');
    expect(inventario).toMatchObject({ cantidad: '6', porLlegar: resumen });
    expect(inventario.sucursales).toEqual([
      expect.objectContaining({ id: central, cantidad: '6', porLlegar: null }),
      expect.objectContaining({
        id: norte,
        cantidad: '0',
        nivel: 'sin',
        porLlegar: resumen,
      }),
    ]);

    const { body } = await como(dueno)
      .get(`/productos/${yerba}/detalle`)
      .expect(200);
    expect(body.stock[0]).toMatchObject({ total: '6' });
    expect(body.stock[0].porLlegar).toEqual([
      {
        sucursalId: norte,
        sucursal: 'Norte',
        origen: 'Centro',
        transferenciaId: id,
        cantidad: '4',
        fechaEstimada: dia(2),
        atrasada: false,
      },
    ]);
  });

  it('no se puede sacar del destino hasta que se recibe; después deja de estar por llegar', async () => {
    const yerba = await conStock('Yerba', 10);
    const id = await enviada({ [yerba]: 4 });
    const devolver = () =>
      enviar({ [yerba]: 1 }, { origenId: norte, destinoId: central });
    expect((await devolver().expect(409)).body.codigo).toBe(
      'STOCK_INSUFICIENTE',
    );
    await recibir(id).expect(204);
    expect((await porLlegar()).total).toBe(0);
    expect((await enInventario('Yerba')).porLlegar).toBeNull();
    await devolver().expect(201);
  });

  it('si llegó menos o se canceló, no queda nada por llegar', async () => {
    const yerba = await conStock('Yerba', 10);
    await recibirCon(await enviada({ [yerba]: 4 }), [[yerba, 3]]).expect(204);
    await cancelar(await enviada({ [yerba]: 2 })).expect(204);
    expect((await porLlegar()).total).toBe(0);
    expect(await stockDe(yerba, norte)).toBe(3);
  });

  it('lista primero lo que llega antes y marca lo atrasado; sin fecha va al final', async () => {
    const [yerba, azucar] = [
      await conStock('Yerba', 10),
      await conStock('Azúcar', 10),
    ];
    await enviada({ [yerba]: 1 });
    await enviada({ [yerba]: 2 }, { fechaEstimada: dia(3) });
    // Hasta el final del día está a tiempo.
    await enviada({ [azucar]: 3 }, { fechaEstimada: dia(0) });
    await atrasar(await enviada({ [yerba]: 4, [azucar]: 5 }), 1);

    const lista = await porLlegar();
    expect(lista).toMatchObject({ total: 5, atrasadas: 2 });
    expect(
      lista.entregas.map((e) => [
        e.producto.nombre,
        e.cantidad,
        e.fechaEstimada,
        e.atrasada,
      ]),
    ).toEqual([
      ['Azúcar', '5', dia(-1), true],
      ['Yerba', '4', dia(-1), true],
      ['Azúcar', '3', dia(0), false],
      ['Yerba', '2', dia(3), false],
      ['Yerba', '1', null, false],
    ]);
    expect((await enInventario('Yerba')).porLlegar).toEqual({
      cantidad: '7',
      entregas: 3,
      fechaEstimada: dia(-1),
      atrasada: true,
    });
    expect(await porLlegar(dueno, '?buscar=azucar')).toMatchObject({
      total: 2,
      atrasadas: 1,
    });

    // En el listado de transferencias, igual.
    const { body } = await como(dueno).get(RUTA).expect(200);
    expect(
      body.transferencias.map((t: { atrasada: boolean }) => t.atrasada),
    ).toEqual([true, false, false, false]);
  });

  it('cada uno ve lo que va a sus sucursales, aunque no pueda transferir', async () => {
    const yerba = await conStock('Yerba', 10);
    const id = await enviada({ [yerba]: 4 });
    const delNorte = await conRol('EMPLEADO', [norte]);
    const delCentro = await conRol('ENCARGADO', [central]);
    expect((await porLlegar(delNorte)).entregas).toEqual([
      expect.objectContaining({ sucursal: 'Norte', cantidad: '4' }),
    ]);
    expect((await porLlegar(delCentro)).total).toBe(0);
    expect((await enInventario('Yerba', delCentro)).porLlegar).toBeNull();
    await cambiarFecha(id, dia(1), delNorte).expect(403);

    // Con una sucursal elegida arriba, solo lo que va a esa.
    await elegir(central);
    expect((await porLlegar()).total).toBe(0);
    await elegir(norte);
    expect((await porLlegar()).total).toBe(1);
  });

  it('de un producto con variantes, cada una tiene lo suyo', async () => {
    const remera = await crear('Remera', {
      variantes: {
        atributos: ['Talle'],
        combinaciones: [{ valores: ['S'] }, { valores: ['M'] }],
      },
    });
    const [s, m] = remera.variantes.map((v) => v.id);
    await como(dueno)
      .post('/stock/carga-inicial', {
        sucursalId: central,
        productos: [{ productoId: m, cantidad: 5 }],
      })
      .expect(204);
    await enviada({ [m]: 2 });
    const { body } = await como(dueno)
      .get(`/productos/${remera.id}/detalle`)
      .expect(200);
    expect(
      body.stock.map((v: { id: string; porLlegar: unknown[] }) => [
        v.id,
        v.porLlegar.length,
      ]),
    ).toEqual([
      [s, 0],
      [m, 1],
    ]);
    // El que se abre es el que las agrupa.
    expect((await porLlegar()).entregas[0].producto).toMatchObject({
      id: remera.id,
      variante: 'M',
    });
  });

  it('un producto que se desactivó en el camino sigue por llegar', async () => {
    const yerba = await conStock('Yerba', 10);
    await enviada({ [yerba]: 4 });
    await prisma.producto.update({
      where: { id: yerba },
      data: { activo: false },
    });
    expect((await porLlegar()).total).toBe(1);
  });

  it('la fecha estimada es opcional y no puede ser anterior a hoy', async () => {
    const yerba = await conStock('Yerba', 10);
    for (const [fechaEstimada, message] of [
      [dia(-1), 'La fecha estimada no puede ser anterior a hoy'],
      ['2027-02-30', ['La fecha no es válida']],
      ['mañana', expect.arrayContaining(['La fecha no es válida'])],
    ]) {
      const res = await enviar({ [yerba]: 1 }, { fechaEstimada }).expect(400);
      expect(res.body.message).toEqual(message);
    }
    expect(await stockDe(yerba)).toBe(10);

    const encargado = await conRol('ENCARGADO', [norte]);
    await enviada({ [yerba]: 1 }, { fechaEstimada: '' });
    await enviada({ [yerba]: 1 }, { fechaEstimada: '2099-12-31' });
    const recibidos = await mensajes(encargado);
    expect(recibidos[0]).toContain('Llegada estimada: 31/12/2099.');
    expect(recibidos[1]).not.toContain('Llegada estimada');
  });

  it('mientras está en camino, la cambian desde cualquiera de las dos sucursales', async () => {
    const yerba = await conStock('Yerba', 10);
    const id = await enviada({ [yerba]: 4 });
    await atrasar(id, 3);
    const delNorte = await conRol('ENCARGADO', [norte]);
    const ver = async () =>
      (await como(delNorte).get(`${RUTA}/${id}`).expect(200)).body;
    expect(await ver()).toMatchObject({
      fechaEstimada: dia(-3),
      atrasada: true,
    });

    await cambiarFecha(id, dia(-1), delNorte).expect(400);
    await cambiarFecha(id, dia(1), delNorte).expect(204);
    expect(await ver()).toMatchObject({
      fechaEstimada: dia(1),
      atrasada: false,
    });
    await cambiarFecha(id, null).expect(204);
    expect(await ver()).toMatchObject({ fechaEstimada: null, atrasada: false });

    const registros = await prisma.auditoria.findMany({
      where: { negocioId, accion: 'transferencia.cambiar_fecha' },
      orderBy: { creadoEn: 'asc' },
    });
    expect(registros.map((r) => r.cambios)).toEqual([
      [{ campo: 'fechaEstimada', antes: dia(-3), despues: dia(1) }],
      [{ campo: 'fechaEstimada', antes: dia(1), despues: null }],
    ]);

    await atrasar(id, 3);
    await recibir(id).expect(204);
    // Ya llegó: no figura como atrasada ni se cambia.
    expect(await ver()).toMatchObject({ atrasada: false });
    expect((await cambiarFecha(id, dia(1)).expect(409)).body.codigo).toBe(
      'TRANSFERENCIA_CERRADA',
    );
  });

  it('lo de otra empresa no se ve ni se cambia', async () => {
    const yerba = await conStock('Yerba', 10);
    const id = await enviada({ [yerba]: 4 });
    const otro = await registrar('otro');
    await crearEmpresa(otro, 'Otra');
    expect((await porLlegar(otro)).total).toBe(0);
    await cambiarFecha(id, dia(1), otro).expect(404);
  });
});
