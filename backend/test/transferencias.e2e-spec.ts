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

describe('Transferencias entre sucursales (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@transferencias-e2e.test';
  const SUFIJO = ' transferencias-e2e';
  const password = 'Segura123';
  const RUTA = '/stock/transferencias';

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
    como(token).post(RUTA, {
      origenId: central,
      destinoId: norte,
      productos: Object.entries(productos).map(([productoId, cantidad]) => ({
        productoId,
        cantidad,
      })),
      ...datos,
    });
  const enviada = async (productos: Record<string, number>) =>
    (await enviar(productos).expect(201)).body.id as string;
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
  const cancelar = (id: string, token = dueno) =>
    como(token).post(`${RUTA}/${id}/cancelacion`);
  const estadoDe = async (id: string) =>
    (await prisma.transferencia.findUniqueOrThrow({ where: { id } })).estado;
  const cambiarPlan = (codigo: string) =>
    prisma.suscripcion.update({
      where: { negocioId },
      data: { plan: { connect: { codigo } } },
    });
  const titulos = async (token: string) =>
    (
      (await como(token).get('/avisos').expect(200)).body.avisos as {
        titulo: string;
      }[]
    ).map((a) => a.titulo);
  const permitirNegativo = () =>
    prisma.negocio.update({
      where: { id: negocioId },
      data: { stockNegativo: 'PERMITIR_CON_AVISO' },
    });
  const stockDe = async (productoId: string, sucursalId = central) => {
    const { cantidad } = await prisma.stock.findUniqueOrThrow({
      where: { productoId_sucursalId: { productoId, sucursalId } },
    });
    return Number(cantidad);
  };
  const movimientos = async () =>
    (
      await prisma.movimientoStock.findMany({
        where: { negocioId },
        orderBy: { creadoEn: 'asc' },
      })
    ).map((m) => ({
      ...m,
      cantidad: Number(m.cantidad),
      stockResultante: Number(m.stockResultante),
    }));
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

  it('al enviarla sale del origen y queda en tránsito; al recibirla entra en el destino', async () => {
    const yerba = await conStock('Yerba', 10);
    const queso = await conStock('Queso', 5, { unidadMedida: 'KG' });
    const res = await enviar(
      { [yerba]: 4, [queso]: 1.25 },
      { observacion: '  En la camioneta ' },
    ).expect(201);
    expect(res.body).toEqual({
      id: expect.any(String),
      enNegativo: [],
      sinReserva: [],
    });
    const { id } = res.body as { id: string };
    expect(await estadoDe(id)).toBe('EN_TRANSITO');
    expect([await stockDe(yerba), await stockDe(queso)]).toEqual([6, 3.75]);
    expect([await stockDe(yerba, norte), await stockDe(queso, norte)]).toEqual([
      0, 0,
    ]);

    await recibir(id).expect(204);
    expect(await estadoDe(id)).toBe('RECIBIDA');
    expect([await stockDe(yerba), await stockDe(queso)]).toEqual([6, 3.75]);
    expect([await stockDe(yerba, norte), await stockDe(queso, norte)]).toEqual([
      4, 1.25,
    ]);
    const deYerba = (await movimientos()).filter((m) => m.productoId === yerba);
    expect(deYerba.slice(1)).toEqual([
      expect.objectContaining({
        tipo: 'TRANSFERENCIA_SALIDA',
        sucursalId: central,
        cantidad: -4,
        stockResultante: 6,
        observacion: 'En la camioneta',
        transferenciaId: id,
        autor: 'dueno',
      }),
      expect.objectContaining({
        tipo: 'TRANSFERENCIA_ENTRADA',
        sucursalId: norte,
        cantidad: 4,
        stockResultante: 4,
        transferenciaId: id,
      }),
    ]);
  });

  it('en tránsito se puede cancelar y el stock vuelve al origen', async () => {
    const yerba = await conStock('Yerba', 10);
    const id = await enviada({ [yerba]: 4 });
    await cancelar(id).expect(204);
    expect(await estadoDe(id)).toBe('CANCELADA');
    expect([await stockDe(yerba), await stockDe(yerba, norte)]).toEqual([
      10, 0,
    ]);
    expect((await movimientos()).at(-1)).toMatchObject({
      tipo: 'TRANSFERENCIA_CANCELADA',
      sucursalId: central,
      cantidad: 4,
      transferenciaId: id,
    });
  });

  it('ya recibida o cancelada, no se vuelve a cerrar', async () => {
    const yerba = await conStock('Yerba', 10);
    const recibida = await enviada({ [yerba]: 1 });
    await recibir(recibida).expect(204);
    const cancelada = await enviada({ [yerba]: 2 });
    await cancelar(cancelada).expect(204);
    for (const [id, message] of [
      [recibida, 'Esta transferencia ya se recibió'],
      [cancelada, 'Esta transferencia se canceló'],
    ]) {
      for (const cerrar of [recibir, cancelar]) {
        const res = await cerrar(id).expect(409);
        expect(res.body).toMatchObject({
          codigo: 'TRANSFERENCIA_CERRADA',
          message,
        });
      }
    }
    expect([await stockDe(yerba), await stockDe(yerba, norte)]).toEqual([9, 1]);
  });

  it('si la reciben y la cancelan a la vez, vale una sola', async () => {
    const yerba = await conStock('Yerba', 10);
    const id = await enviada({ [yerba]: 4 });
    const respuestas = await Promise.all([
      recibir(id),
      cancelar(id),
      recibir(id),
      cancelar(id),
    ]);
    expect(respuestas.filter((r) => r.status === 204)).toHaveLength(1);
    expect(respuestas.filter((r) => r.status === 409)).toHaveLength(3);
    expect((await stockDe(yerba)) + (await stockDe(yerba, norte))).toBe(10);
  });

  it('dos envíos a la vez no sacan más de lo que hay', async () => {
    const yerba = await conStock('Yerba', 10);
    const respuestas = await Promise.all([
      enviar({ [yerba]: 6 }),
      enviar({ [yerba]: 6 }),
    ]);
    expect(respuestas.map((r) => r.status).toSorted((a, b) => a - b)).toEqual([
      201, 409,
    ]);
    expect(await stockDe(yerba)).toBe(4);
  });

  it('si no alcanza, no envía nada y dice cuánto hay', async () => {
    const yerba = await conStock('Yerba', 3);
    const azucar = await conStock('Azúcar', 10);
    const res = await enviar({ [yerba]: 4, [azucar]: 1 }).expect(409);
    expect(res.body).toMatchObject({
      codigo: 'STOCK_INSUFICIENTE',
      faltantes: [{ productoId: yerba, disponible: '3' }],
      message: 'No hay stock suficiente en Centro: Yerba (hay 3)',
    });
    expect(await stockDe(azucar)).toBe(10);
    expect(await prisma.transferencia.count({ where: { negocioId } })).toBe(0);
    expect(await movimientos()).toHaveLength(2);
  });

  it('si la empresa permite el negativo, la envía y avisa cuáles quedaron así', async () => {
    await permitirNegativo();
    const yerba = await conStock('Yerba', 3);
    const azucar = await conStock('Azúcar', 10);
    const res = await enviar({ [yerba]: 4, [azucar]: 1 }).expect(201);
    expect(res.body.enNegativo).toEqual([yerba]);
    expect(await stockDe(yerba)).toBe(-1);
  });

  it('valida las sucursales, los productos y las cantidades', async () => {
    const yerba = await conStock('Yerba', 10);
    const casos: [
      Record<string, number>,
      Record<string, string>,
      string | RegExp,
    ][] = [
      [{ [yerba]: 1 }, { destinoId: central }, /otra sucursal/],
      [{ [yerba]: 1.5 }, {}, /^Yerba: .*entera$/],
      [{}, {}, 'Agregá al menos un producto'],
      [{ [yerba]: 0 }, {}, /mayor que 0/],
      [{ [yerba]: -1 }, {}, /mayor que 0/],
    ];
    for (const [productos, datos, mensaje] of casos) {
      const res = await enviar(productos, datos).expect(400);
      expect(String(res.body.message)).toMatch(mensaje);
    }
    await prisma.producto.update({
      where: { id: yerba },
      data: { activo: false },
    });
    await enviar({ [yerba]: 1 }).expect(404);
    expect(await stockDe(yerba)).toBe(10);
  });

  it('el destino tiene que estar activo y dentro del plan', async () => {
    const yerba = await conStock('Yerba', 10);
    for (const data of [
      { activa: false },
      { activa: true, soloConsulta: true },
    ]) {
      await prisma.sucursal.update({ where: { id: norte }, data });
      const res = await enviar({ [yerba]: 1 }).expect(409);
      expect(res.body.message).toMatch(/^La sucursal de destino/);
      const destinos = await como(dueno).get(`${RUTA}/destinos`).expect(200);
      expect(destinos.body).toEqual([{ id: central, nombre: 'Centro' }]);
    }
    expect(await stockDe(yerba)).toBe(10);
  });

  it('enviar y desactivar el destino a la vez: nunca queda en camino a una desactivada', async () => {
    const yerba = await conStock('Yerba', 10);
    const [envio, baja] = await Promise.all([
      enviar({ [yerba]: 1 }),
      servidor()
        .patch(`/api/sucursales/${norte}/estado`)
        .set('Authorization', `Bearer ${dueno}`)
        .send({ activa: false }),
    ]);
    expect([
      [201, 409],
      [409, 200],
    ]).toContainEqual([envio.status, baja.status]);
  });

  it('cada encargado envía y cancela desde su sucursal, y recibe en la suya', async () => {
    const yerba = await conStock('Yerba', 10);
    const deCentro = await conRol('ENCARGADO', [central]);
    // Otro Encargado, en Norte.
    const deNorte = await registrar('norte');
    const rol = await prisma.rol.findFirstOrThrow({
      where: { negocioId, clave: 'ENCARGADO' },
    });
    const { id: usuarioId } = await prisma.usuario.update({
      where: { email: `norte${DOMINIO}` },
      data: { negocioId, rolId: rol.id },
    });
    await prisma.usuarioSucursal.create({
      data: { usuarioId, sucursalId: norte, negocioId },
    });

    // A una sucursal que no tiene asignada también le puede enviar.
    await enviar({ [yerba]: 1 }, { token: deNorte }).expect(403);
    const { body } = await enviar({ [yerba]: 1 }, { token: deCentro }).expect(
      201,
    );
    const id = body.id as string;
    const ver = async (token: string) =>
      (await como(token).get(`${RUTA}/${id}`).expect(200)).body;
    expect(await ver(deCentro)).toMatchObject({
      puedeRecibir: false,
      puedeCancelar: true,
    });
    expect(await ver(deNorte)).toMatchObject({
      puedeRecibir: true,
      puedeCancelar: false,
    });
    await recibir(id, deCentro).expect(403);
    await cancelar(id, deNorte).expect(403);
    await recibir(id, deNorte).expect(204);
    expect(await ver(deNorte)).toMatchObject({
      puedeRecibir: false,
      puedeCancelar: false,
      cerradaPor: 'norte',
    });

    // Avisos: al destino cuando sale, y al origen cuando llega.
    expect(await titulos(deNorte)).toEqual(['Mercadería en camino a Norte']);
    expect(await titulos(deCentro)).toEqual(['Norte recibió la mercadería']);

    // Entre otras dos, ni la ve.
    const sur = await crearSucursal('Sur');
    const ajena = await enviar({ [yerba]: 1 }, { destinoId: sur }).expect(201);
    await como(deNorte).get(`${RUTA}/${ajena.body.id}`).expect(404);
    await recibir(ajena.body.id as string, deNorte).expect(404);
  });

  it('sin el permiso solo se la puede ver, desde sus movimientos', async () => {
    const yerba = await conStock('Yerba', 10);
    const id = await enviada({ [yerba]: 1 });
    const empleado = await conRol('EMPLEADO', [central, norte]);
    await enviar({ [yerba]: 1 }, { token: empleado }).expect(403);
    await recibir(id, empleado).expect(403);
    await cancelar(id, empleado).expect(403);
    await como(empleado).get(RUTA).expect(403);

    const { body } = await como(empleado).get('/stock/movimientos').expect(200);
    expect(body.movimientos[0].transferenciaId).toBe(id);
    const detalle = await como(empleado)
      .get(`/productos/${yerba}/movimientos`)
      .expect(200);
    expect(detalle.body.movimientos[0].transferenciaId).toBe(id);
    const res = await como(empleado).get(`${RUTA}/${id}`).expect(200);
    expect(res.body).toMatchObject({
      puedeRecibir: false,
      puedeCancelar: false,
    });
  });

  it('solo se envía con el plan Completo; lo que quedó en camino se puede cerrar', async () => {
    const yerba = await conStock('Yerba', 10);
    const una = await enviada({ [yerba]: 1 });
    const otra = await enviada({ [yerba]: 2 });
    const baja = await como(dueno).get('/plan/baja?plan=INTERMEDIO');
    expect(baja.body.transferenciasEnTransito).toBe(2);

    await cambiarPlan('INTERMEDIO');
    // Como lo deja la baja de plan.
    await prisma.sucursal.update({
      where: { id: norte },
      data: { soloConsulta: true },
    });
    const res = await enviar({ [yerba]: 1 }).expect(403);
    expect(res.body).toMatchObject({
      codigo: 'FUNCION_NO_INCLUIDA',
      planRequerido: { codigo: 'COMPLETO' },
    });
    await como(dueno).get(RUTA).expect(403);
    const fuera = await recibir(una).expect(403);
    expect(fuera.body.codigo).toBe('SUCURSAL_SOLO_CONSULTA');
    await cancelar(una).expect(204);
    await cancelar(otra).expect(204);
    expect(await stockDe(yerba)).toBe(10);
  });

  it('un producto que se desactivó en el camino igual entra', async () => {
    const yerba = await conStock('Yerba', 4);
    const id = await enviada({ [yerba]: 4 });
    await prisma.producto.update({
      where: { id: yerba },
      data: { activo: false },
    });
    await recibir(id).expect(204);
    expect(await stockDe(yerba, norte)).toBe(4);
  });

  it('lista las de la sucursal elegida arriba o las de todas, y filtra por estado', async () => {
    const yerba = await conStock('Yerba', 10);
    const sur = await crearSucursal('Sur');
    const aNorte = await enviada({ [yerba]: 1 });
    const { body } = await enviar({ [yerba]: 1 }, { destinoId: sur }).expect(
      201,
    );
    const aSur = body.id as string;
    await recibir(aSur).expect(204);
    const lista = async (query = '') => {
      const res = await como(dueno).get(`${RUTA}${query}`).expect(200);
      return (res.body.transferencias as { id: string }[]).map((t) => t.id);
    };
    expect(await lista()).toEqual([aSur, aNorte]);
    expect(await lista('?estado=EN_TRANSITO')).toEqual([aNorte]);
    await como(dueno).get(`${RUTA}?estado=PERDIDA`).expect(400);
    await prisma.usuario.update({
      where: { email: `dueno${DOMINIO}` },
      data: { sucursalActivaId: norte },
    });
    expect(await lista()).toEqual([aNorte]);
    const res = await como(dueno).get(RUTA).expect(200);
    expect(res.body).toEqual({
      transferencias: [
        {
          id: aNorte,
          estado: 'EN_TRANSITO',
          enviadaPor: 'dueno',
          creadoEn: expect.any(String),
          fechaEstimada: null,
          atrasada: false,
          cerradaPor: null,
          cerradaEn: null,
          origen: { id: central, nombre: 'Centro' },
          destino: { id: norte, nombre: 'Norte' },
          productos: 1,
          conDiferencias: false,
        },
      ],
      total: 1,
      pagina: 1,
      paginas: 1,
    });
  });

  it('busca o escanea qué enviar, con lo que hay en el origen', async () => {
    const yerba = await conStock('Yerba', 10, { codigosBarras: ['INT-1'] });
    const remera = await crear('Remera', {
      sku: 'REM',
      variantes: {
        atributos: ['Talle'],
        combinaciones: [{ valores: ['M'] }, { valores: ['L'] }],
      },
    });
    const buscar = async (texto: string) =>
      (
        await como(dueno)
          .get(`${RUTA}/productos`)
          .query({ sucursalId: central, buscar: texto })
          .expect(200)
      ).body as { id: string; cantidad: string }[];
    // Primero los que tienen stock. El que agrupa variantes no se envía.
    expect((await buscar('')).map((p) => p.id)).toEqual([
      yerba,
      ...remera.variantes.map((v) => v.id),
    ]);
    expect(await buscar('REM')).toHaveLength(2);
    expect(await buscar('INT-1')).toMatchObject([
      { id: yerba, nombre: 'Yerba', variante: null, cantidad: '10' },
    ]);
    const escanear = (codigo: string) =>
      como(dueno)
        .get(`${RUTA}/por-codigo`)
        .query({ sucursalId: central, codigo });
    expect((await escanear('INT-1').expect(200)).body).toMatchObject({
      id: yerba,
      cantidad: '10',
    });
    const agrupa = await escanear('REM').expect(409);
    expect(agrupa.body.message).toMatch(/la que querés transferir$/);
  });

  it('queda en el registro de actividad', async () => {
    const yerba = await conStock('Yerba', 10);
    const id = await enviada({ [yerba]: 4 });
    await recibir(id).expect(204);
    const registros = await prisma.auditoria.findMany({
      where: { negocioId, accion: { startsWith: 'transferencia.' } },
      orderBy: { creadoEn: 'asc' },
    });
    expect(registros).toMatchObject([
      {
        accion: 'transferencia.enviar',
        entidadId: id,
        entidad: 'Centro → Norte',
      },
      {
        accion: 'transferencia.recibir',
        entidadId: id,
        entidad: 'Centro → Norte',
      },
    ]);
    expect(registros[0].cambios).toEqual([
      { campo: 'origen', antes: null, despues: 'Centro' },
      { campo: 'destino', antes: null, despues: 'Norte' },
      { campo: 'productos', antes: null, despues: ['Yerba: 4'] },
    ]);
  });

  describe('recepción con diferencias (HU-02-32)', () => {
    it('suma lo que llegó y lo que falta queda como merma del origen', async () => {
      const yerba = await conStock('Yerba', 10, { precioCosto: 60 });
      const queso = await conStock('Queso', 5, { unidadMedida: 'KG' });
      const id = await enviada({ [yerba]: 4, [queso]: 1.25 });
      await recibirCon(id, [[yerba, 3]], {
        observacion: ' Caja golpeada ',
      }).expect(204);

      expect(await estadoDe(id)).toBe('RECIBIDA');
      expect([await stockDe(yerba), await stockDe(yerba, norte)]).toEqual([
        6, 3,
      ]);
      expect(await stockDe(queso, norte)).toBe(1.25);
      const deYerba = (await movimientos()).filter(
        (m) => m.productoId === yerba && m.transferenciaId === id,
      );
      const enOrigen = {
        sucursalId: central,
        motivo: 'ROTURA',
        observacion: 'Caja golpeada',
      };
      expect(
        deYerba.filter((m) => m.tipo !== 'TRANSFERENCIA_SALIDA'),
      ).toMatchObject([
        {
          tipo: 'TRANSFERENCIA_ENTRADA',
          sucursalId: norte,
          cantidad: 3,
          stockResultante: 3,
          motivo: null,
        },
        {
          ...enOrigen,
          tipo: 'TRANSFERENCIA_DIFERENCIA',
          cantidad: 1,
          stockResultante: 7,
        },
        { ...enOrigen, tipo: 'MERMA', cantidad: -1, stockResultante: 6 },
      ]);
      const totales = await como(dueno).get('/stock/mermas').expect(200);
      expect(totales.body).toMatchObject({
        total: { importe: '60' },
        porTipo: [{ tipo: 'ROTURA' }],
        porSucursal: [{ id: central }],
      });
    });

    it('o vuelve al stock del origen, según lo que se elija en cada producto', async () => {
      const yerba = await conStock('Yerba', 10);
      const azucar = await conStock('Azúcar', 10);
      const id = await enviada({ [yerba]: 4, [azucar]: 5 });
      await recibirCon(id, [
        [yerba, 0, 'FALTANTE', 'ORIGEN'],
        [azucar, 2, 'FALTANTE', 'MERMA'],
      ]).expect(204);
      expect([await stockDe(yerba), await stockDe(yerba, norte)]).toEqual([
        10, 0,
      ]);
      expect([await stockDe(azucar), await stockDe(azucar, norte)]).toEqual([
        5, 2,
      ]);
      const { body } = await como(dueno).get('/stock/mermas').expect(200);
      expect(body.porTipo).toMatchObject([
        { tipo: 'FALTANTE', cantidades: [{ cantidad: '3' }] },
      ]);
      // El faltante es solo de las transferencias.
      await como(dueno)
        .post('/stock/mermas', {
          sucursalId: central,
          tipo: 'FALTANTE',
          productos: [{ productoId: yerba, cantidad: 1 }],
        })
        .expect(400);
    });

    it('no se puede recibir más de lo enviado, y cada diferencia lleva motivo y destino', async () => {
      const yerba = await conStock('Yerba', 10);
      const otro = await conStock('Otro', 10);
      const id = await enviada({ [yerba]: 4 });
      const casos: [[string, number, string?, string?][], RegExp][] = [
        [[[yerba, 5]], /^Yerba: no se puede recibir más .*\(4 unidades\)$/],
        [[[yerba, 4]], /llegó todo/],
        [[[yerba, 1.5]], /entera/],
        [[[yerba, -1]], /desde 0/],
        [[[yerba, 3, '']], /por qué llegó menos/],
        [[[yerba, 3, 'OTRO']], /por qué llegó menos/],
        [[[yerba, 3, 'ROBO', '']], /qué hacer/],
        [[[otro, 1]], /no es de esta transferencia/],
        [
          [
            [yerba, 3],
            [yerba, 2],
          ],
          /repetido/,
        ],
      ];
      for (const [diferencias, mensaje] of casos) {
        const res = await recibirCon(id, diferencias).expect(400);
        expect(String(res.body.message)).toMatch(mensaje);
      }
      expect(await estadoDe(id)).toBe('EN_TRANSITO');
      expect(await stockDe(yerba, norte)).toBe(0);
    });

    it('el origen ve la diferencia y recibe el aviso', async () => {
      const yerba = await conStock('Yerba', 10);
      const deCentro = await conRol('ENCARGADO', [central]);
      const id = await enviada({ [yerba]: 4 });
      const completa = await enviada({ [yerba]: 1 });
      await recibir(completa).expect(204);
      await recibirCon(id, [[yerba, 3]], { observacion: 'Golpeada' }).expect(
        204,
      );

      const { body } = await como(deCentro).get(`${RUTA}/${id}`).expect(200);
      expect(body).toMatchObject({
        observacionRecepcion: 'Golpeada',
        productos: [
          {
            productoId: yerba,
            cantidad: '4',
            recibida: '3',
            motivoDiferencia: 'ROTURA',
            destinoDiferencia: 'MERMA',
          },
        ],
      });
      const lista = await como(deCentro).get(RUTA).expect(200);
      expect(
        (lista.body.transferencias as { conDiferencias: boolean }[]).map(
          (t) => t.conDiferencias,
        ),
      ).toEqual([false, true]);
      const entera = await como(deCentro)
        .get(`${RUTA}/${completa}`)
        .expect(200);
      expect(entera.body.productos).toMatchObject([
        { recibida: '1', motivoDiferencia: null, destinoDiferencia: null },
      ]);
      const avisos = await como(deCentro).get('/avisos').expect(200);
      expect(avisos.body.avisos[0]).toMatchObject({
        titulo: 'Norte recibió menos de lo enviado',
        mensaje:
          'Yerba: llegaron 3 de 4 unidades. Motivo: rotura. Lo que falta se registró como merma.',
      });
      const registro = await prisma.auditoria.findFirstOrThrow({
        where: { negocioId, accion: 'transferencia.recibir', entidadId: id },
      });
      expect(registro.cambios).toEqual([
        { campo: 'observacion', antes: null, despues: 'Golpeada' },
        {
          campo: 'diferencias',
          antes: null,
          despues: ['Yerba: llegaron 3 de 4 unidades (rotura, merma)'],
        },
      ]);
    });

    it('la merma no toca la alerta del origen ni depende de que tenga stock', async () => {
      await permitirNegativo();
      const yerba = await conStock('Yerba', 3);
      await prisma.stock.update({
        where: {
          productoId_sucursalId: { productoId: yerba, sucursalId: central },
        },
        data: { minimo: 5 },
      });
      const id = await enviada({ [yerba]: 4 });
      await prisma.negocio.update({
        where: { id: negocioId },
        data: { stockNegativo: 'NO_PERMITIR' },
      });
      const alerta = () =>
        prisma.stock.findUniqueOrThrow({
          where: {
            productoId_sucursalId: { productoId: yerba, sucursalId: central },
          },
          select: { alertaDesde: true, cantidad: true },
        });
      const antes = await alerta();
      expect(antes.alertaDesde).not.toBeNull();
      const avisos = await prisma.aviso.count({
        where: { negocioId, tipo: 'STOCK_MINIMO' },
      });
      await recibirCon(id, [[yerba, 0]]).expect(204);
      expect(await alerta()).toEqual(antes);
      expect(
        await prisma.aviso.count({
          where: { negocioId, tipo: 'STOCK_MINIMO' },
        }),
      ).toBe(avisos);
    });

    it('sus movimientos no se anulan desde el historial', async () => {
      const yerba = await conStock('Yerba', 10);
      const id = await enviada({ [yerba]: 4 });
      await recibirCon(id, [[yerba, 3]]).expect(204);
      const { body } = await como(dueno)
        .get('/stock/movimientos?tipo=MERMA')
        .expect(200);
      expect(body.movimientos).toMatchObject([
        { transferenciaId: id, sePuedeAnular: false },
      ]);
      const res = await como(dueno)
        .post(`/stock/movimientos/${body.movimientos[0].id}/anulacion`, {
          motivo: 'Me equivoqué',
        })
        .expect(409);
      expect(res.body.message).toMatch(/corregí el stock con un ajuste$/);
      // En el historial, la merma va después de lo que vuelve.
      const todos = await como(dueno).get('/stock/movimientos').expect(200);
      const tipos = (todos.body.movimientos as { tipo: string }[]).map(
        (m) => m.tipo,
      );
      expect(tipos.indexOf('MERMA')).toBe(
        tipos.indexOf('TRANSFERENCIA_DIFERENCIA') - 1,
      );
    });

    it('a un origen en solo consulta no vuelve nada: solo puede ser merma', async () => {
      const yerba = await conStock('Yerba', 10);
      const id = await enviada({ [yerba]: 4 });
      await prisma.sucursal.update({
        where: { id: central },
        data: { soloConsulta: true },
      });
      const { body } = await como(dueno).get(`${RUTA}/${id}`).expect(200);
      expect(body).toMatchObject({ puedeRecibir: true, puedeVolver: false });
      const res = await recibirCon(id, [[yerba, 3, 'ROBO', 'ORIGEN']]).expect(
        409,
      );
      expect(res.body.message).toMatch(/solo consulta.*merma$/);
      await recibirCon(id, [[yerba, 3, 'ROBO', 'MERMA']]).expect(204);
      expect([await stockDe(yerba), await stockDe(yerba, norte)]).toEqual([
        6, 3,
      ]);
    });

    it('solo la recibe el destino, y dos a la vez cuentan una sola', async () => {
      const yerba = await conStock('Yerba', 10);
      const deCentro = await conRol('ENCARGADO', [central]);
      const id = await enviada({ [yerba]: 4 });
      await recibirCon(id, [[yerba, 3]], { token: deCentro }).expect(403);
      const respuestas = await Promise.all([
        recibirCon(id, [[yerba, 3]]),
        recibirCon(id, [[yerba, 2, 'FALTANTE', 'ORIGEN']]),
        cancelar(id),
      ]);
      expect(respuestas.map((r) => r.status).toSorted((a, b) => a - b)).toEqual(
        [204, 409, 409],
      );
    });

    it('dos que se cruzan entre las mismas sucursales no se traban', async () => {
      const yerba = await conStock('Yerba', 20);
      const azucar = await conStock('Azúcar', 20);
      const ida = await enviada({ [yerba]: 10, [azucar]: 10 });
      await recibir(ida).expect(204);
      const nueva = await enviada({ [yerba]: 4, [azucar]: 4 });
      const { body } = await enviar(
        { [yerba]: 4, [azucar]: 4 },
        { origenId: norte, destinoId: central },
      ).expect(201);
      const respuestas = await Promise.all(
        [nueva, body.id as string].map((id) =>
          recibirCon(id, [
            [yerba, 3, 'FALTANTE', 'ORIGEN'],
            [azucar, 1],
          ]),
        ),
      );
      expect(respuestas.map((r) => r.status)).toEqual([204, 204]);
      expect((await stockDe(yerba)) + (await stockDe(yerba, norte))).toBe(20);
      expect((await stockDe(azucar)) + (await stockDe(azucar, norte))).toBe(14);
    });
  });

  it('las de otra empresa no existen, y ninguna se borra', async () => {
    const yerba = await conStock('Yerba', 10);
    const id = await enviada({ [yerba]: 1 });
    const otro = await registrar('otro');
    const otraEmpresa = await crearEmpresa(otro, 'Otra');
    await como(otro).get(`${RUTA}/${id}`).expect(404);
    await recibir(id, otro).expect(404);
    await cancelar(id, otro).expect(404);
    const ajena = await prisma.sucursal.findFirstOrThrow({
      where: { negocioId: otraEmpresa },
    });
    await enviar({ [yerba]: 1 }, { destinoId: ajena.id }).expect(409);
    await enviar({ [yerba]: 1 }, { origenId: ajena.id }).expect(403);
    await expect(
      prisma.deEmpresa(negocioId).transferencia.delete({ where: { id } }),
    ).rejects.toThrow(/no se borra/);
  });
});
