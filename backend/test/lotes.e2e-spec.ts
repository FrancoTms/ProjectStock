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

type Lotes = {
  controlaVencimiento: boolean;
  lotes: {
    id: string;
    codigo: string;
    vencimiento: string;
    cantidad: string;
    vencido: boolean;
  }[];
  sinLote: string;
};

describe('Lotes y fechas de vencimiento (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@lotes-e2e.test';
  const SUFIJO = ' lotes-e2e';
  const password = 'Segura123';

  // Tres lotes, cargados sin orden de vencimiento.
  const JUNIO = { codigo: 'L-JUN', vencimiento: '2099-06-30' };
  const ENERO = { codigo: 'L-ENE', vencimiento: '2099-01-31' };
  const MARZO = { codigo: 'L-MAR', vencimiento: '2099-03-31' };

  let dueno: string;
  let negocioId: string;
  let central: string;
  let norte: string;

  const servidor = () => request(app.getHttpServer());
  const como = (token: string) => ({
    get: (url: string) =>
      servidor().get(`/api${url}`).set('Authorization', `Bearer ${token}`),
    post: (url: string, datos: object = {}) =>
      servidor()
        .post(`/api${url}`)
        .set('Authorization', `Bearer ${token}`)
        .send(datos),
    put: (url: string, datos: object) =>
      servidor()
        .put(`/api${url}`)
        .set('Authorization', `Bearer ${token}`)
        .send(datos),
    patch: (url: string, datos: object) =>
      servidor()
        .patch(`/api${url}`)
        .set('Authorization', `Bearer ${token}`)
        .send(datos),
  });
  const crear = async (nombre: string, datos: object = {}) => {
    const res = await como(dueno)
      .post('/productos', {
        nombre,
        unidadMedida: 'UNIDAD',
        precioVenta: 100,
        controlaVencimiento: true,
        ...datos,
      })
      .expect(201);
    return res.body as { id: string; variantes: { id: string }[] };
  };
  const cargar = (
    productoId: string,
    cantidad: number,
    lotes?: object[],
    datos: object = {},
  ) =>
    como(dueno).post('/stock/carga-inicial', {
      sucursalId: central,
      productos: [{ productoId, cantidad, lotes, ...datos }],
    });
  // 10 de junio, 4 de enero y 6 de marzo: 20 en el Centro.
  const conLotes = async (nombre = 'Yogur') => {
    const { id } = await crear(nombre);
    await cargar(id, 20, [
      { ...JUNIO, cantidad: 10 },
      { ...ENERO, cantidad: 4 },
      { ...MARZO, cantidad: 6 },
    ]).expect(204);
    return id;
  };
  const ajustar = (
    productoId: string,
    operacion: string,
    cantidad: number,
    stockActual: number,
    datos: object = {},
  ) =>
    como(dueno).post('/stock/ajustes', {
      sucursalId: central,
      productoId,
      operacion,
      motivo: 'DEVOLUCION',
      cantidad,
      stockActual,
      ...datos,
    });
  const lotesDe = async (
    productoId: string,
    sucursalId = central,
    token = dueno,
  ) =>
    (
      await como(token)
        .get(`/stock/lotes?productoId=${productoId}&sucursalId=${sucursalId}`)
        .expect(200)
    ).body as Lotes;
  // { 'L-ENE': 4, …, sinLote: 0 }
  const resumen = async (productoId: string, sucursalId = central) => {
    const { lotes, sinLote } = await lotesDe(productoId, sucursalId);
    return {
      ...Object.fromEntries(lotes.map((l) => [l.codigo, Number(l.cantidad)])),
      sinLote: Number(sinLote),
    };
  };
  const loteId = async (productoId: string, codigo: string) =>
    (await lotesDe(productoId)).lotes.find((l) => l.codigo === codigo)!.id;
  const stockDe = async (productoId: string, sucursalId = central) =>
    Number(
      (
        await prisma.stock.findUniqueOrThrow({
          where: { productoId_sucursalId: { productoId, sucursalId } },
        })
      ).cantidad,
    );
  // Del más nuevo al más viejo, con lo que se movió de cada lote.
  const movimientos = async (productoId: string) => {
    const { body } = await como(dueno)
      .get(`/productos/${productoId}/movimientos`)
      .expect(200);
    return (
      body.movimientos as {
        id: string;
        cantidad: string;
        lotes: { codigo: string; cantidad: string }[];
      }[]
    ).map((m) => ({
      id: m.id,
      cantidad: Number(m.cantidad),
      lotes: m.lotes.map((l) => [l.codigo, Number(l.cantidad)]),
    }));
  };
  const permitirNegativo = () =>
    prisma.negocio.update({
      where: { id: negocioId },
      data: { stockNegativo: 'PERMITIR_CON_AVISO' },
    });
  const cambiarPlan = (codigo: string) =>
    prisma.suscripcion.update({
      where: { negocioId },
      data: { plan: { connect: { codigo } } },
    });
  const editar = async (id: string, datos: object) => {
    const { body } = await como(dueno).get(`/productos/${id}`).expect(200);
    return como(dueno).patch(`/productos/${id}`, {
      nombre: body.nombre,
      unidadMedida: body.unidadMedida,
      precioVenta: Number(body.precioVenta),
      actualizadoEn: body.actualizadoEn,
      ...datos,
    });
  };
  const enviar = async (productoId: string, cantidad: number, datos = {}) =>
    (
      await como(dueno)
        .post('/stock/transferencias', {
          origenId: central,
          destinoId: norte,
          productos: [{ productoId, cantidad, ...datos }],
        })
        .expect(201)
    ).body.id as string;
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
  const conRol = async (clave: ClaveRol, sucursalIds: string[]) => {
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
    await cambiarPlan('COMPLETO');
    ({ id: central } = await prisma.sucursal.findFirstOrThrow({
      where: { negocioId },
    }));
    norte = (
      await como(dueno).post('/sucursales', { nombre: 'Norte' }).expect(201)
    ).body.id as string;
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  describe('al entrar stock', () => {
    it('pide el lote y el vencimiento, y no guarda nada si faltan', async () => {
      const { id } = await crear('Yogur');
      const { body } = await cargar(id, 20).expect(400);
      expect(body).toMatchObject({ codigo: 'LOTE_REQUERIDO', productoId: id });
      expect(body.message).toContain('Yogur');
      await cargar(id, 20, []).expect(400);
      expect(await stockDe(id)).toBe(0);
      expect(await movimientos(id)).toEqual([]);

      await cargar(id, 20, [{ ...ENERO, cantidad: 20 }]).expect(204);
      await ajustar(id, 'SUMAR', 5, 20).expect(400);
      await ajustar(id, 'FIJAR', 25, 20).expect(400);
      expect(await stockDe(id)).toBe(20);
    });

    it('el stock es la suma de los lotes, primero el que vence antes', async () => {
      const id = await conLotes();
      const { controlaVencimiento, lotes, sinLote } = await lotesDe(id);
      expect(controlaVencimiento).toBe(true);
      expect(lotes).toMatchObject([
        { ...ENERO, cantidad: '4', vencido: false },
        { ...MARZO, cantidad: '6', vencido: false },
        { ...JUNIO, cantidad: '10', vencido: false },
      ]);
      expect(Number(sinLote)).toBe(0);
      expect(await stockDe(id)).toBe(20);
    });

    it('suma al lote que ya estaba, aunque se escriba con otras mayúsculas', async () => {
      const id = await conLotes();
      await ajustar(id, 'SUMAR', 5, 20, {
        lotes: [{ ...ENERO, codigo: ' l-ene ', cantidad: 5 }],
      }).expect(200);
      // Al fijar, el lote es de lo que se agrega.
      await ajustar(id, 'FIJAR', 28, 25, {
        lotes: [{ codigo: 'NUEVO', vencimiento: '2099-02-01', cantidad: 3 }],
      }).expect(200);
      expect(await resumen(id)).toEqual({
        'L-ENE': 9,
        NUEVO: 3,
        'L-MAR': 6,
        'L-JUN': 10,
        sinLote: 0,
      });
      expect((await movimientos(id))[0].lotes).toEqual([['NUEVO', 3]]);
    });

    it('rechaza lotes que no cierran', async () => {
      const id = await conLotes();
      const mal = async (lotes: object[], estado = 400) =>
        (await ajustar(id, 'SUMAR', 5, 20, { lotes }).expect(estado)).body as {
          codigo?: string;
          message: string | string[];
        };
      expect((await mal([{ ...ENERO, cantidad: 4 }])).message).toContain(
        'los lotes suman 4',
      );
      expect(
        (
          await mal([
            { ...ENERO, cantidad: 2 },
            { ...ENERO, cantidad: 3 },
          ])
        ).message,
      ).toContain('repetido');
      await mal([{ ...ENERO, cantidad: 2.5 }]);
      await mal([{ ...ENERO, cantidad: 0 }]);
      await mal([{ ...ENERO, codigo: ' ', cantidad: 5 }]);
      await mal([{ ...ENERO, vencimiento: '2099-02-30', cantidad: 5 }]);
      await mal([{ ...ENERO, vencimiento: null, cantidad: 5 }]);
      await mal([{ ...ENERO, vencimiento: '31/01/2099', cantidad: 5 }]);
      const otraFecha = await mal(
        [{ ...ENERO, vencimiento: '2099-01-30', cantidad: 5 }],
        409,
      );
      expect(otraFecha.codigo).toBe('LOTE_CON_OTRA_FECHA');
      expect(otraFecha.message).toContain('31/01/2099');
      expect(await stockDe(id)).toBe(20);
    });

    it('marca los vencidos', async () => {
      const { id } = await crear('Crema');
      await cargar(id, 3, [
        { codigo: 'VIEJO', vencimiento: '2020-01-01', cantidad: 3 },
      ]).expect(204);
      expect((await lotesDe(id)).lotes).toMatchObject([
        { codigo: 'VIEJO', vencido: true },
      ]);
    });

    it('sin control de vencimiento, todo sigue igual', async () => {
      const { id } = await crear('Lapicera', {
        controlaVencimiento: undefined,
      });
      await cargar(id, 10).expect(204);
      // Los lotes que se manden no se usan.
      await ajustar(id, 'SUMAR', 5, 10, {
        lotes: [{ ...ENERO, cantidad: 1 }],
      }).expect(200);
      await ajustar(id, 'RESTAR', 3, 15).expect(200);
      expect(await stockDe(id)).toBe(12);
      expect(await lotesDe(id)).toEqual({
        controlaVencimiento: false,
        lotes: [],
        sinLote: '0',
      });
      expect(await prisma.lote.count({ where: { negocioId } })).toBe(0);
      expect((await movimientos(id)).map((m) => m.lotes)).toEqual([[], [], []]);
    });
  });

  describe('al salir stock', () => {
    it('descuenta primero el lote que vence antes', async () => {
      const id = await conLotes();
      await ajustar(id, 'RESTAR', 7, 20).expect(200);
      expect(await resumen(id)).toEqual({
        'L-MAR': 3,
        'L-JUN': 10,
        sinLote: 0,
      });
      expect((await movimientos(id))[0]).toMatchObject({
        cantidad: -7,
        lotes: [
          ['L-ENE', -4],
          ['L-MAR', -3],
        ],
      });
    });

    it('se puede elegir otro lote', async () => {
      const id = await conLotes();
      const junio = await loteId(id, 'L-JUN');
      await ajustar(id, 'RESTAR', 7, 20, { loteId: junio }).expect(200);
      await como(dueno)
        .post('/stock/mermas', {
          sucursalId: central,
          tipo: 'ROTURA',
          productos: [{ productoId: id, cantidad: 2, loteId: junio }],
        })
        .expect(204);
      expect(await resumen(id)).toEqual({
        'L-ENE': 4,
        'L-MAR': 6,
        'L-JUN': 1,
        sinLote: 0,
      });
      const { body } = await ajustar(id, 'RESTAR', 2, 11, {
        loteId: junio,
      }).expect(409);
      expect(body.codigo).toBe('LOTE_INSUFICIENTE');
      expect(body.message).toContain('L-JUN');
      expect(await stockDe(id)).toBe(11);
    });

    it('no acepta un lote de otro producto ni un dato inválido', async () => {
      const id = await conLotes();
      const otro = await loteId(await conLotes('Leche'), 'L-ENE');
      const { body } = await ajustar(id, 'RESTAR', 1, 20, {
        loteId: otro,
      }).expect(409);
      expect(body.codigo).toBe('LOTE_NO_DISPONIBLE');
      await ajustar(id, 'RESTAR', 1, 20, { loteId: 'cualquiera' }).expect(400);
      // Vacío = sin elegir.
      await ajustar(id, 'RESTAR', 1, 20, { loteId: '' }).expect(200);
      await ajustar(id, 'RESTAR', 1, 19, { loteId: null }).expect(200);
      expect(await resumen(id)).toMatchObject({ 'L-ENE': 2 });
    });

    it('dos salidas a la vez no sacan dos veces lo mismo', async () => {
      const id = await conLotes();
      const merma = () =>
        como(dueno).post('/stock/mermas', {
          sucursalId: central,
          tipo: 'ROTURA',
          productos: [{ productoId: id, cantidad: 6 }],
        });
      const estados = await Promise.all([merma(), merma(), merma()]);
      expect(estados.map((r) => r.status)).toEqual([204, 204, 204]);
      expect(await resumen(id)).toEqual({ 'L-JUN': 2, sinLote: 0 });
    });

    it('lo que queda en negativo se descuenta de lo próximo que entra', async () => {
      const id = await conLotes();
      await permitirNegativo();
      await ajustar(id, 'RESTAR', 25, 20).expect(200);
      expect(await resumen(id)).toEqual({ sinLote: -5 });
      await ajustar(id, 'SUMAR', 8, -5, {
        lotes: [{ ...MARZO, cantidad: 8 }],
      }).expect(200);
      expect(await resumen(id)).toEqual({ 'L-MAR': 3, sinLote: 0 });
      expect(await stockDe(id)).toBe(3);
    });
  });

  describe('al anular un movimiento', () => {
    it('vuelve a los mismos lotes', async () => {
      const id = await conLotes();
      await ajustar(id, 'RESTAR', 7, 20).expect(200);
      const [salida] = await movimientos(id);
      await como(dueno)
        .post(`/stock/movimientos/${salida.id}/anulacion`, { motivo: 'Error' })
        .expect(200);
      const completo = { 'L-ENE': 4, 'L-MAR': 6, 'L-JUN': 10, sinLote: 0 };
      expect(await resumen(id)).toEqual(completo);

      await ajustar(id, 'SUMAR', 2, 20, {
        lotes: [{ ...JUNIO, cantidad: 2 }],
      }).expect(200);
      const [entrada] = await movimientos(id);
      await como(dueno)
        .post(`/stock/movimientos/${entrada.id}/anulacion`, { motivo: 'Error' })
        .expect(200);
      // De junio, no del que vence antes.
      expect(await resumen(id)).toEqual(completo);
    });

    it('si la fecha estaba mal, se puede volver a cargar con la correcta', async () => {
      const { id } = await crear('Yogur');
      await ajustar(id, 'SUMAR', 5, 0, {
        lotes: [{ ...ENERO, cantidad: 5 }],
      }).expect(200);
      const [entrada] = await movimientos(id);
      await como(dueno)
        .post(`/stock/movimientos/${entrada.id}/anulacion`, { motivo: 'Error' })
        .expect(200);
      expect(await resumen(id)).toEqual({ sinLote: 0 });
      await ajustar(id, 'SUMAR', 1, 0, {
        lotes: [{ ...ENERO, vencimiento: '2099-01-30', cantidad: 1 }],
      }).expect(200);
      expect((await lotesDe(id)).lotes).toMatchObject([
        { codigo: 'L-ENE', vencimiento: '2099-01-30' },
      ]);
    });
  });

  describe('en las transferencias', () => {
    it('llega con los lotes con los que salió', async () => {
      const id = await conLotes();
      const envio = await enviar(id, 7);
      const { body } = await como(dueno)
        .get(`/stock/transferencias/${envio}`)
        .expect(200);
      expect(body.productos[0].lotes).toMatchObject([
        { ...ENERO, cantidad: '4' },
        { ...MARZO, cantidad: '3' },
      ]);
      expect(await resumen(id, norte)).toEqual({ sinLote: 0 });
      await como(dueno)
        .post(`/stock/transferencias/${envio}/recepcion`)
        .expect(204);
      expect(await resumen(id)).toEqual({
        'L-MAR': 3,
        'L-JUN': 10,
        sinLote: 0,
      });
      expect(await resumen(id, norte)).toEqual({
        'L-ENE': 4,
        'L-MAR': 3,
        sinLote: 0,
      });
    });

    it('al cancelar vuelve al mismo lote, también si se eligió', async () => {
      const id = await conLotes();
      const envio = await enviar(id, 7, { loteId: await loteId(id, 'L-JUN') });
      expect(await resumen(id)).toMatchObject({ 'L-JUN': 3, 'L-ENE': 4 });
      await como(dueno)
        .post(`/stock/transferencias/${envio}/cancelacion`)
        .expect(204);
      expect(await resumen(id)).toEqual({
        'L-ENE': 4,
        'L-MAR': 6,
        'L-JUN': 10,
        sinLote: 0,
      });
    });

    it('si llega menos, falta de lo que vence más tarde', async () => {
      const recibir = (envio: string, productoId: string, destino: string) =>
        como(dueno)
          .post(`/stock/transferencias/${envio}/recepcion`, {
            diferencias: [
              { productoId, recibida: 5, motivo: 'ROTURA', destino },
            ],
          })
          .expect(204);
      const merma = await conLotes();
      await recibir(await enviar(merma, 7), merma, 'MERMA');
      const enNorte = { 'L-ENE': 4, 'L-MAR': 1, sinLote: 0 };
      expect(await resumen(merma, norte)).toEqual(enNorte);
      expect(await resumen(merma)).toEqual({
        'L-MAR': 3,
        'L-JUN': 10,
        sinLote: 0,
      });

      const vuelve = await conLotes('Leche');
      await recibir(await enviar(vuelve, 7), vuelve, 'ORIGEN');
      expect(await resumen(vuelve, norte)).toEqual(enNorte);
      expect(await resumen(vuelve)).toEqual({
        'L-MAR': 5,
        'L-JUN': 10,
        sinLote: 0,
      });
    });
  });

  it('en un recuento, lo que falta sale de lo que vence antes y lo que sobra queda sin lote', async () => {
    const falta = await conLotes();
    const sobra = await conLotes('Leche');
    const { body } = await como(dueno)
      .post('/stock/recuentos', { sucursalId: central, alcance: 'TOTAL' })
      .expect(201);
    const ruta = `/stock/recuentos/${body.id}`;
    for (const [id, cantidad] of [
      [falta, 15],
      [sobra, 22],
    ]) {
      await como(dueno)
        .put(`${ruta}/productos/${id}`, { cantidad, anterior: null })
        .expect(200);
    }
    await como(dueno).post(`${ruta}/finalizacion`).expect(204);
    const { cerradoEn } = await prisma.recuento.findUniqueOrThrow({
      where: { id: body.id },
    });
    await como(dueno)
      .post(`${ruta}/aprobacion`, { finalizadoEn: cerradoEn!.toISOString() })
      .expect((r) => expect(r.status).toBeLessThan(300));
    expect(await resumen(falta)).toEqual({
      'L-MAR': 5,
      'L-JUN': 10,
      sinLote: 0,
    });
    expect(await resumen(sobra)).toEqual({
      'L-ENE': 4,
      'L-MAR': 6,
      'L-JUN': 10,
      sinLote: 2,
    });
  });

  describe('activar y desactivar el control', () => {
    const conStock = async () => {
      const { id } = await crear('Yogur', { controlaVencimiento: false });
      await cargar(id, 10).expect(204);
      return id;
    };

    it('lo que había queda sin lote, sale al final y se puede identificar', async () => {
      const id = await conStock();
      expect((await editar(id, { controlaVencimiento: true })).status).toBe(
        200,
      );
      expect(await resumen(id)).toEqual({ sinLote: 10 });

      const identificar = (lotes: object[], token = dueno) =>
        como(token).post('/stock/lotes', {
          productoId: id,
          sucursalId: central,
          lotes,
        });
      const { body } = await identificar([{ ...ENERO, cantidad: 6 }]).expect(
        200,
      );
      expect(Number(body.sinLote)).toBe(4);
      expect(
        (await identificar([{ ...MARZO, cantidad: 5 }]).expect(409)).body
          .codigo,
      ).toBe('LOTE_INSUFICIENTE');
      await identificar([]).expect(400);
      // El stock no cambió, así que no es un movimiento.
      expect(await stockDe(id)).toBe(10);
      expect(await movimientos(id)).toHaveLength(1);
      expect(
        await prisma.auditoria.count({
          where: { negocioId, accion: 'stock.identificar_lotes' },
        }),
      ).toBe(1);

      await ajustar(id, 'RESTAR', 1, 10, { loteId: 'SIN_LOTE' }).expect(200);
      expect(await resumen(id)).toEqual({ 'L-ENE': 6, sinLote: 3 });
      await ajustar(id, 'RESTAR', 7, 9).expect(200);
      expect(await resumen(id)).toEqual({ sinLote: 2 });
    });

    it('no identifica lotes de uno sin control, inactivo ni de otra sucursal', async () => {
      const id = await conStock();
      const identificar = (sucursalId: string, token = dueno) =>
        como(token).post('/stock/lotes', {
          productoId: id,
          sucursalId,
          lotes: [{ ...ENERO, cantidad: 1 }],
        });
      expect((await identificar(central).expect(409)).body.codigo).toBe(
        'SIN_CONTROL_DE_VENCIMIENTO',
      );
      const encargado = await conRol('ENCARGADO', [norte]);
      await identificar(central, encargado).expect(403);
      await como(encargado)
        .get(`/stock/lotes?productoId=${id}&sucursalId=${central}`)
        .expect(403);
      await editar(id, { controlaVencimiento: true });
      await prisma.producto.update({ where: { id }, data: { activo: false } });
      await identificar(central).expect((r) =>
        expect(r.status).toBeGreaterThanOrEqual(400),
      );
      expect(await resumen(id)).toEqual({ sinLote: 10 });
    });

    it('al desactivarlo avisa que se pierden los lotes, y el stock sigue igual', async () => {
      const id = await conLotes();
      const { status, body } = await editar(id, { controlaVencimiento: false });
      expect(status).toBe(409);
      expect(body.codigo).toBe('PRODUCTO_CON_LOTES');
      expect(body.message).toContain('3 lotes');
      // Sin tocar el control no hace falta confirmar nada.
      expect((await editar(id, { precioVenta: 120 })).status).toBe(200);
      expect((await editar(id, { controlaVencimiento: true })).status).toBe(
        200,
      );

      const res = await editar(id, {
        controlaVencimiento: false,
        aunquePierdaLotes: true,
      });
      expect(res.status).toBe(200);
      expect(await stockDe(id)).toBe(20);
      await ajustar(id, 'SUMAR', 1, 20).expect(200);
      // Lo que se movió sigue en el historial.
      expect((await movimientos(id)).at(-1)!.lotes).toHaveLength(3);
      // Si se vuelve a activar, empieza de cero.
      await editar(id, { controlaVencimiento: true });
      expect(await resumen(id)).toEqual({ sinLote: 21 });
    });

    it('vale para todas las variantes', async () => {
      const { id, variantes } = await crear('Queso', {
        variantes: {
          atributos: ['Tamaño'],
          combinaciones: [{ valores: ['Chico'] }, { valores: ['Grande'] }],
        },
      });
      await cargar(variantes[0].id, 5).expect(400);
      await cargar(variantes[0].id, 5, [{ ...ENERO, cantidad: 5 }]).expect(204);
      await cargar(variantes[1].id, 5, [{ ...ENERO, cantidad: 5 }]).expect(204);
      const { body } = await editar(id, { controlaVencimiento: false });
      expect(body.message).toContain('2 lotes');
      await editar(id, { controlaVencimiento: false, aunquePierdaLotes: true });
      await ajustar(variantes[0].id, 'SUMAR', 5, 5).expect(200);
    });

    it('activarlo depende del plan, y usarlo no', async () => {
      const id = await conLotes();
      const comun = await conStock();
      await cambiarPlan('BASICO');
      await como(dueno)
        .post('/productos', {
          nombre: 'Manteca',
          unidadMedida: 'UNIDAD',
          precioVenta: 1,
          controlaVencimiento: true,
        })
        .expect((r) => expect(r.status).toBeGreaterThanOrEqual(400));
      expect(
        (await editar(comun, { controlaVencimiento: true })).status,
      ).toBeGreaterThanOrEqual(400);
      expect((await editar(comun, { precioVenta: 5 })).status).toBe(200);
      expect(
        (await editar(id, { controlaVencimiento: true, precioVenta: 5 }))
          .status,
      ).toBe(200);
      await ajustar(id, 'RESTAR', 1, 20).expect(200);
      expect(await resumen(id)).toMatchObject({ 'L-ENE': 3 });
    });
  });

  it('se ven en el detalle, en el historial y en el Excel', async () => {
    const id = await conLotes();
    const { body } = await como(dueno)
      .get(`/productos/${id}/detalle`)
      .expect(200);
    expect(body.controlaVencimiento).toBe(true);
    const enCentral = body.stock[0].sucursales.find(
      (s: { id: string }) => s.id === central,
    );
    expect(enCentral.lotes.lista).toMatchObject([
      { ...ENERO, cantidad: '4' },
      { ...MARZO, cantidad: '6' },
      { ...JUNIO, cantidad: '10' },
    ]);
    expect(Number(enCentral.lotes.sinLote)).toBe(0);

    const historial = await como(dueno).get('/stock/movimientos').expect(200);
    expect(historial.body.movimientos[0].lotes).toMatchObject([
      { ...ENERO, cantidad: '4' },
      { ...MARZO, cantidad: '6' },
      { ...JUNIO, cantidad: '10' },
    ]);
    await como(dueno).get('/stock/movimientos/excel').expect(200);
  });

  it('la importación no le carga stock inicial, porque no dice los lotes', async () => {
    const { id } = await crear('Yogur', { sku: 'YOG-1' });
    const archivo = Buffer.from(
      'SKU;Nombre;Unidad de medida;Precio de venta;Stock inicial\r\nYOG-1;Yogur;Unidad;100;8',
    );
    const { body } = await servidor()
      .post('/api/productos/importacion/revision')
      .set('Authorization', `Bearer ${dueno}`)
      .field('existentes', 'actualizar')
      .field('sucursalId', central)
      .attach('archivo', archivo, 'productos.csv')
      .expect(200);
    expect(JSON.stringify(body)).toContain('lleva control de vencimiento');
    expect(await stockDe(id)).toBe(0);
  });

  it('no muestra ni mueve lotes de otra empresa', async () => {
    const id = await conLotes();
    const ajeno = await registrar('ajeno');
    await crearEmpresa(ajeno, 'Kiosco');
    await como(ajeno)
      .get(`/stock/lotes?productoId=${id}&sucursalId=${central}`)
      .expect((r) => expect(r.status).toBeGreaterThanOrEqual(400));
    await como(ajeno)
      .post('/stock/lotes', {
        productoId: id,
        sucursalId: central,
        lotes: [{ ...ENERO, cantidad: 1 }],
      })
      .expect((r) => expect(r.status).toBeGreaterThanOrEqual(400));
  });
});
