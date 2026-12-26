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

describe('Reserva de stock (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@reservas-e2e.test';
  const SUFIJO = ' reservas-e2e';
  const password = 'Segura123';
  const RUTA = '/stock/reservas';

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
    como(token).post('/stock/transferencias', {
      origenId: central,
      destinoId: norte,
      productos: Object.entries(productos).map(([productoId, cantidad]) => ({
        productoId,
        cantidad,
      })),
      ...datos,
    });
  const enInventario = async (nombre: string, token = dueno) =>
    (await como(token).get(`/stock?buscar=${nombre}`).expect(200)).body
      .productos[0];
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

  const reservar = (
    productoId: string,
    cantidad: number,
    {
      token = dueno,
      ...datos
    }: { token?: string; [campo: string]: unknown } = {},
  ) =>
    como(token).post(RUTA, {
      productoId,
      sucursalId: central,
      cantidad,
      referencia: 'Juana Pérez',
      vencimiento: dia(3),
      ...datos,
    });
  const reservada = async (
    productoId: string,
    cantidad: number,
    datos: Record<string, unknown> = {},
  ) =>
    (await reservar(productoId, cantidad, datos).expect(201)).body.id as string;
  const cancelar = (id: string, token = dueno) =>
    como(token).post(`${RUTA}/${id}/cancelacion`);
  // Ya creada, pasó el día hasta el que valía.
  const vencer = (id: string) =>
    prisma.reserva.update({
      where: { id },
      data: { vencimiento: new Date(`${dia(-1)}T00:00:00Z`) },
    });
  const lista = async (filtros = '', token = dueno) =>
    (await como(token).get(`${RUTA}${filtros}`).expect(200)).body as {
      reservas: {
        id: string;
        referencia: string;
        estado: string;
        dias: number;
        alcanza: boolean;
        canceladaPor: string | null;
      }[];
      total: number;
      hayReservas: boolean;
    };
  const ajustar = (
    productoId: string,
    operacion: string,
    cantidad: number,
    stockActual: number,
  ) =>
    como(dueno).post('/stock/ajustes', {
      productoId,
      sucursalId: central,
      operacion,
      cantidad,
      stockActual,
      motivo: 'OTRO',
    });
  const permitirNegativo = () =>
    prisma.negocio.update({
      where: { id: negocioId },
      data: { stockNegativo: 'PERMITIR_CON_AVISO' },
    });
  const darReservar = async (clave: ClaveRol) => {
    const rol = await prisma.rol.findFirstOrThrow({
      where: { negocioId, clave },
    });
    const permiso = await prisma.permiso.findUniqueOrThrow({
      where: { codigo: 'stock.reservar' },
    });
    await prisma.rolPermiso.create({
      data: { rolId: rol.id, permisoId: permiso.id, negocioId },
    });
  };

  it('al reservar baja el disponible y el stock físico no cambia', async () => {
    const yerba = await conStock('Yerba', 10);
    const { body } = await reservar(yerba, 4).expect(201);
    expect(body).toMatchObject({ disponible: '6' });

    const esperado = { cantidad: '10', reservado: '4', disponible: '6' };
    const inventario = await enInventario('Yerba');
    expect(inventario).toMatchObject(esperado);
    expect(inventario.sucursales).toEqual([
      expect.objectContaining({ id: central, ...esperado }),
      expect.objectContaining({
        id: norte,
        cantidad: '0',
        reservado: '0',
        disponible: '0',
      }),
    ]);
    const detalle = await como(dueno)
      .get(`/productos/${yerba}/detalle`)
      .expect(200);
    expect(detalle.body.stock[0]).toMatchObject({
      total: '10',
      reservado: '4',
      disponible: '6',
    });
    expect(detalle.body.stock[0].sucursales[0]).toMatchObject(esperado);
    const productos = await como(dueno).get('/productos').expect(200);
    expect(productos.body.productos[0]).toMatchObject({
      stock: '10',
      reservado: '4',
    });
    // No es un movimiento: solo está la carga inicial.
    expect(
      await prisma.movimientoStock.count({ where: { productoId: yerba } }),
    ).toBe(1);
  });

  it('no se puede reservar más que lo disponible, aunque se permita el stock negativo', async () => {
    const yerba = await conStock('Yerba', 5);
    await reservada(yerba, 3);
    await permitirNegativo();
    const { body } = await reservar(yerba, 3).expect(409);
    expect(body).toMatchObject({
      codigo: 'DISPONIBLE_INSUFICIENTE',
      stock: '5',
      reservado: '3',
      disponible: '2',
      message:
        'No se puede reservar más de lo disponible en Centro: 2 unidades',
    });
    await reservada(yerba, 2);
    expect((await reservar(yerba, 1).expect(409)).body.message).toBe(
      'No queda nada disponible en Centro para reservar',
    );
    // En otra sucursal no hay.
    await reservar(yerba, 1, { sucursalId: norte }).expect(409);
  });

  it('si dos personas reservan lo mismo a la vez, vale una sola', async () => {
    const yerba = await conStock('Yerba', 5);
    const res = await Promise.all([1, 2, 3].map(() => reservar(yerba, 4)));
    expect(res.map((r) => r.status).toSorted()).toEqual([201, 409, 409]);
  });

  it('al cancelar o al vencer, la cantidad vuelve a estar disponible', async () => {
    const yerba = await conStock('Yerba', 10);
    const una = await reservada(yerba, 4);
    const otra = await reservada(yerba, 6);
    await cancelar(una).expect(204);
    expect(await enInventario('Yerba')).toMatchObject({ disponible: '4' });
    await vencer(otra);
    expect(await enInventario('Yerba')).toMatchObject({
      cantidad: '10',
      reservado: '0',
      disponible: '10',
    });
    await reservada(yerba, 10);
    // Las cerradas no se vuelven a cerrar.
    for (const id of [una, otra]) {
      expect((await cancelar(id).expect(409)).body.codigo).toBe(
        'RESERVA_CERRADA',
      );
    }
  });

  it('si se cancela dos veces a la vez, vale la primera', async () => {
    const id = await reservada(await conStock('Yerba', 10), 4);
    const res = await Promise.all([cancelar(id), cancelar(id)]);
    expect(res.map((r) => r.status).toSorted()).toEqual([204, 409]);
  });

  it('vale hasta el final del día elegido, desde hoy y hasta un año', async () => {
    const yerba = await conStock('Yerba', 10);
    await reservada(yerba, 1, { vencimiento: dia(0) });
    expect(await enInventario('Yerba')).toMatchObject({ reservado: '1' });
    await reservada(yerba, 1, { vencimiento: dia(365) });
    for (const vencimiento of [dia(-1), dia(366), '', '2027-02-30', null]) {
      await reservar(yerba, 1, { vencimiento }).expect(400);
    }
  });

  it('pide la referencia y una cantidad válida para la unidad', async () => {
    const yerba = await conStock('Yerba', 10);
    for (const datos of [
      { referencia: '  ' },
      { referencia: undefined },
      { referencia: 'a'.repeat(121) },
      { cantidad: 0 },
      { cantidad: -1 },
      { cantidad: 1.5 },
    ]) {
      await reservar(yerba, 1, datos).expect(400);
    }
    const queso = await conStock('Queso', 2, { unidadMedida: 'KG' });
    await reservada(queso, 0.75);
    expect(await enInventario('Queso')).toMatchObject({ disponible: '1.25' });
  });

  it('lista las vigentes, las vencidas y las canceladas, y busca por la referencia', async () => {
    const yerba = await conStock('Yerba', 20);
    const lejos = await reservada(yerba, 1, { vencimiento: dia(9) });
    const cerca = await reservada(yerba, 2, {
      vencimiento: dia(1),
      referencia: 'Pedido 100%',
    });
    const vencida = await reservada(yerba, 3);
    await vencer(vencida);
    const cancelada = await reservada(yerba, 4);
    await cancelar(cancelada).expect(204);

    const vigentes = await lista();
    expect(vigentes.reservas.map((r) => r.id)).toEqual([cerca, lejos]);
    expect(vigentes.reservas[0]).toMatchObject({
      cantidad: '2',
      dias: 1,
      estado: 'VIGENTE',
      alcanza: true,
      creadaPor: 'dueno',
      sucursal: 'Centro',
      producto: { id: yerba, nombre: 'Yerba' },
    });
    expect((await lista('?estado=VENCIDA')).reservas).toEqual([
      expect.objectContaining({ id: vencida, estado: 'VENCIDA', dias: -1 }),
    ]);
    expect((await lista('?estado=CANCELADA')).reservas).toEqual([
      expect.objectContaining({ id: cancelada, canceladaPor: 'dueno' }),
    ]);
    const buscar = async (texto: string) =>
      (await lista(`?buscar=${encodeURIComponent(texto)}`)).reservas.map(
        (r) => r.id,
      );
    expect(await buscar('100%')).toEqual([cerca]);
    expect(await buscar('juana')).toEqual([lejos]);
    expect(await buscar('yerba')).toEqual([cerca, lejos]);
    expect(await lista('?buscar=nada')).toMatchObject({
      total: 0,
      hayReservas: true,
    });
  });

  it('una transferencia no se lleva lo reservado, pero sí lo demás', async () => {
    const yerba = await conStock('Yerba', 5);
    await reservada(yerba, 3);
    const encontrados = await como(dueno)
      .get(`/stock/transferencias/productos?sucursalId=${central}&buscar=yerba`)
      .expect(200);
    expect(encontrados.body[0]).toMatchObject({
      cantidad: '5',
      reservado: '3',
    });

    const { body } = await enviar({ [yerba]: 3 }).expect(409);
    expect(body).toMatchObject({
      codigo: 'STOCK_INSUFICIENTE',
      faltantes: [{ productoId: yerba, disponible: '2', reservado: '3' }],
      message:
        'No hay stock suficiente en Centro: Yerba (hay 5, con 3 en reservas)',
    });
    const enviada = await enviar({ [yerba]: 2 }).expect(201);
    expect(enviada.body).toMatchObject({ enNegativo: [], sinReserva: [] });
  });

  it('con stock negativo permitido, la transferencia sale y avisa que no alcanza para lo reservado', async () => {
    const yerba = await conStock('Yerba', 5);
    await reservada(yerba, 3);
    await permitirNegativo();
    const { body } = await enviar({ [yerba]: 4 }).expect(201);
    expect(body).toMatchObject({ enNegativo: [], sinReserva: [yerba] });
    expect((await lista()).reservas[0].alcanza).toBe(false);
    expect(await enInventario('Yerba')).toMatchObject({
      cantidad: '1',
      disponible: '-2',
    });
  });

  it('un ajuste corrige el stock aunque esté reservado, y la reserva queda marcada', async () => {
    const yerba = await conStock('Yerba', 5);
    await reservada(yerba, 3);
    await ajustar(yerba, 'FIJAR', 1, 5).expect(200);
    expect((await lista()).reservas[0].alcanza).toBe(false);
    await ajustar(yerba, 'SUMAR', 2, 1).expect(200);
    expect((await lista()).reservas[0].alcanza).toBe(true);
  });

  it('de un producto con variantes se reserva cada una', async () => {
    const { id, variantes } = await crear('Remera', {
      variantes: {
        atributos: ['Talle'],
        combinaciones: [{ valores: ['S'] }, { valores: ['M'] }],
      },
    });
    const [s] = variantes;
    await ajustar(s.id, 'SUMAR', 4, 0).expect(200);
    await reservar(id, 1).expect(404);
    await reservada(s.id, 1);
    // Se abre el que las agrupa.
    expect((await lista('?buscar=remera')).reservas).toEqual([
      expect.objectContaining({
        producto: expect.objectContaining({ id, variante: 'S' }),
      }),
    ]);
    const { body } = await como(dueno).get('/productos').expect(200);
    expect(body.productos[0]).toMatchObject({ stock: '4', reservado: '1' });
    expect(body.productos[0].variantes[0]).toMatchObject({ reservado: '1' });
    expect(body.productos[0].variantes[1]).toMatchObject({ reservado: '0' });
  });

  it('un producto inactivo no se reserva', async () => {
    const yerba = await conStock('Yerba', 5);
    await prisma.producto.update({
      where: { id: yerba },
      data: { activo: false },
    });
    await reservar(yerba, 1).expect(404);
  });

  it('el empleado reserva con el permiso y solo en sus sucursales', async () => {
    const yerba = await conStock('Yerba', 10);
    const ajena = await reservada(yerba, 1);
    const empleado = await conRol('EMPLEADO', [norte]);
    expect((await reservar(yerba, 1, { token: empleado })).body.codigo).toBe(
      'SIN_PERMISO',
    );
    await darReservar('EMPLEADO');
    expect((await reservar(yerba, 1, { token: empleado })).body.codigo).toBe(
      'SIN_ACCESO_SUCURSAL',
    );
    await cancelar(ajena, empleado).expect(404);
    expect((await lista('', empleado)).total).toBe(0);
    await enviar({ [yerba]: 3 }).expect(201);
    const { id } = await prisma.transferencia.findFirstOrThrow({
      where: { negocioId },
    });
    await como(dueno).post(`/stock/transferencias/${id}/recepcion`).expect(204);
    const suya = await reservada(yerba, 2, {
      token: empleado,
      sucursalId: norte,
    });
    await cancelar(suya, empleado).expect(204);
  });

  it('reservar depende del plan; ver y cancelar, no', async () => {
    const yerba = await conStock('Yerba', 10);
    const id = await reservada(yerba, 1);
    await prisma.suscripcion.update({
      where: { negocioId },
      data: { plan: { connect: { codigo: 'BASICO' } } },
    });
    expect((await reservar(yerba, 1).expect(403)).body.codigo).toBe(
      'FUNCION_NO_INCLUIDA',
    );
    expect((await lista()).total).toBe(1);
    await cancelar(id).expect(204);
  });

  it('otra empresa no la ve, no la cancela ni reserva sus productos', async () => {
    const yerba = await conStock('Yerba', 10);
    const id = await reservada(yerba, 1);
    const otro = await registrar('otro');
    const otraEmpresa = await crearEmpresa(otro, 'Otra');
    await prisma.suscripcion.update({
      where: { negocioId: otraEmpresa },
      data: { plan: { connect: { codigo: 'COMPLETO' } } },
    });
    const { id: suya } = await prisma.sucursal.findFirstOrThrow({
      where: { negocioId: otraEmpresa },
    });
    expect((await lista('', otro)).hayReservas).toBe(false);
    await cancelar(id, otro).expect(404);
    await reservar(yerba, 1, { token: otro }).expect(403);
    await reservar(yerba, 1, { token: otro, sucursalId: suya }).expect(404);
  });

  it('queda en el registro de actividad', async () => {
    const id = await reservada(await conStock('Yerba', 10), 4);
    await cancelar(id).expect(204);
    const registros = await prisma.auditoria.findMany({
      where: { negocioId, entidadId: id },
      orderBy: { creadoEn: 'asc' },
    });
    expect(registros).toEqual([
      expect.objectContaining({ accion: 'reserva.crear', entidad: 'Yerba' }),
      expect.objectContaining({ accion: 'reserva.cancelar' }),
    ]);
  });
});
