import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import type { ClaveRol } from './../src/permisos/catalogo.js';
import { cargarPlanes } from './../src/planes/cargar-planes.js';
import { fechaLocal, sumarDias } from './../src/planes/vencimiento.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { AvisosVencimientoService } from './../src/stock/avisos-vencimiento.service.js';
import { registrarMovimientos } from './../src/stock/registrar-movimientos.js';
import { borrarEmpresas } from './borrar-empresas.js';
import { borrarUsuarios } from './borrar-usuarios.js';
import { verificarCorreo } from './verificar-correo.js';

type Vencimientos = {
  lotes: {
    id: string;
    codigo: string;
    vencimiento: string;
    dias: number;
    cantidad: string;
    valor?: string | null;
    productoId: string;
    producto: { id: string; nombre: string; variante: string | null };
    sucursalId: string;
    sucursal: string;
  }[];
  vencidos: { lotes: number; valor?: string; sinCosto?: number };
  porVencer: { lotes: number; valor?: string; sinCosto?: number };
  diasDeAviso: number;
  total: number;
  pagina: number;
  paginas: number;
};

describe('Alertas de vencimiento (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@vencimientos-e2e.test';
  const SUFIJO = ' vencimientos-e2e';
  const password = 'Segura123';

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
  // En cuántos días vence cada lote, según la hora de la empresa.
  const ZONA = 'America/Argentina/Buenos_Aires';
  const enDias = (dias: number) =>
    sumarDias(fechaLocal(new Date(), ZONA), dias);
  // Un producto con un lote por cada vencimiento: { L1: [-2, 5] } = venció hace 2 días, hay 5.
  const conLotes = async (
    nombre: string,
    lotes: Record<string, [dias: number, cantidad: number]>,
    datos: object = {},
    sucursalId = central,
  ) => {
    const { id } = await crear(nombre, datos);
    await cargar(id, lotes, sucursalId);
    return id;
  };
  const cargar = (
    productoId: string,
    lotes: Record<string, [dias: number, cantidad: number]>,
    sucursalId = central,
  ) =>
    como(dueno)
      .post('/stock/carga-inicial', {
        sucursalId,
        productos: [
          {
            productoId,
            cantidad: Object.values(lotes).reduce((s, [, c]) => s + c, 0),
            lotes: Object.entries(lotes).map(([codigo, [dias, cantidad]]) => ({
              codigo,
              vencimiento: enDias(dias),
              cantidad,
            })),
          },
        ],
      })
      .expect(204);
  const listar = async (token = dueno, query = '') =>
    (await como(token).get(`/stock/vencimientos${query}`).expect(200))
      .body as Vencimientos;
  const codigos = async (token = dueno, query = '') =>
    (await listar(token, query)).lotes.map((l) => l.codigo);
  // La tarea diaria, a esa hora de Argentina dentro de unos días.
  const pasar = (dias = 0, hora = '12:00') =>
    app
      .get(AvisosVencimientoService)
      .avisar(new Date(`${enDias(dias)}T${hora}:00-03:00`), negocioId);
  // Del más viejo al más nuevo, sin los demás tipos.
  const avisos = async (token = dueno) =>
    (
      (await como(token).get('/avisos').expect(200)).body.avisos as {
        titulo: string;
        mensaje: string;
        sucursal: string;
        ruta: string;
      }[]
    )
      .filter((a) => a.ruta === '/stock/vencimientos')
      .map(({ titulo, mensaje, sucursal }) => ({ titulo, mensaje, sucursal }))
      .reverse();
  const titulos = async (token = dueno) =>
    (await avisos(token)).map((a) => a.titulo);
  const dia = (dias: number) => enDias(dias).split('-').reverse().join('/');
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

  describe('el listado', () => {
    it('trae los vencidos y los que vencen en los próximos 30 días', async () => {
      await conLotes('Yogur', {
        VIEJO: [-2, 5],
        HOY: [0, 3],
        LIMITE: [30, 4],
        LEJOS: [31, 6],
      });
      await crear('Sin control', { controlaVencimiento: false });
      const lista = await listar();
      expect(lista).toMatchObject({
        vencidos: { lotes: 1 },
        porVencer: { lotes: 2 },
        diasDeAviso: 30,
        total: 3,
      });
      // Primero lo que vence antes. El día del vencimiento todavía sirve.
      expect(
        lista.lotes.map((l) => [l.codigo, l.dias, Number(l.cantidad)]),
      ).toEqual([
        ['VIEJO', -2, 5],
        ['HOY', 0, 3],
        ['LIMITE', 30, 4],
      ]);
      expect(lista.lotes[0]).toMatchObject({
        vencimiento: enDias(-2),
        sucursal: 'Casa central',
        producto: { nombre: 'Yogur' },
      });
    });

    it('sigue los días que eligió la empresa', async () => {
      await conLotes('Yogur', { A: [5, 1], B: [31, 1] });
      await como(dueno)
        .patch('/empresas/actual/preferencias', { diasAvisoVencimiento: 40 })
        .expect(200);
      expect(await codigos()).toEqual(['A', 'B']);
      await como(dueno)
        .patch('/empresas/actual/preferencias', { diasAvisoVencimiento: 4 })
        .expect(200);
      expect(await listar()).toMatchObject({ diasDeAviso: 4, total: 0 });
    });

    it('muestra el valor a costo solo a quien puede verlo', async () => {
      await conLotes(
        'Yogur',
        { A: [-1, 5], B: [3, 2] },
        { precioCosto: 10.55 },
      );
      await conLotes('Queso', { C: [-1, 1] });
      const lista = await listar();
      const valores = Object.fromEntries(
        lista.lotes.map((l) => [l.codigo, l.valor && Number(l.valor)]),
      );
      expect(valores).toEqual({ A: 52.75, B: 21.1, C: null });
      expect(Number(lista.vencidos.valor)).toBe(52.75);
      expect(lista.vencidos.sinCosto).toBe(1);
      expect(Number(lista.porVencer.valor)).toBe(21.1);

      const empleado = await conRol('EMPLEADO', [central]);
      const sinCostos = await listar(empleado);
      expect(sinCostos.total).toBe(3);
      expect(JSON.stringify(sinCostos)).not.toMatch(/valor|sinCosto/);
    });

    it('se filtra por estado, categoría, producto y lote', async () => {
      const categoria = (
        await como(dueno).post('/categorias', { nombre: 'Lácteos' }).expect(201)
      ).body.id as string;
      await conLotes(
        'Yogur',
        { A: [-1, 1], B: [3, 1] },
        { categoriaId: categoria },
      );
      await conLotes('Pan', { 'P%1': [2, 1] });
      expect(await codigos(dueno, '?estado=VENCIDO')).toEqual(['A']);
      const porVencer = await listar(dueno, '?estado=POR_VENCER');
      expect(porVencer.lotes.map((l) => l.codigo)).toEqual(['P%1', 'B']);
      // Los totales son de los dos, para poder pasar de uno a otro.
      expect(porVencer).toMatchObject({ total: 2, vencidos: { lotes: 1 } });
      expect(await codigos(dueno, `?categoria=${categoria}`)).toEqual([
        'A',
        'B',
      ]);
      expect(await codigos(dueno, '?buscar=yog')).toEqual(['A', 'B']);
      expect(await codigos(dueno, '?buscar=p%251')).toEqual(['P%1']);
      await como(dueno).get('/stock/vencimientos?estado=OTRO').expect(400);
    });

    it('solo trae las sucursales de cada uno, con stock y de productos activos', async () => {
      const yogur = await conLotes('Yogur', { CENTRO: [1, 1] });
      await cargar(yogur, { NORTE: [2, 1] }, norte);
      const encargado = await conRol('ENCARGADO', [norte]);
      expect(await codigos()).toEqual(['CENTRO', 'NORTE']);
      expect(await codigos(encargado)).toEqual(['NORTE']);

      const otro = await registrar('otro');
      await crearEmpresa(otro, 'Otra');
      expect(await codigos(otro)).toEqual([]);

      await prisma.lote.updateMany({
        where: { negocioId, codigo: 'NORTE' },
        data: { cantidad: 0 },
      });
      expect(await codigos()).toEqual(['CENTRO']);
      await prisma.producto.update({
        where: { id: yogur },
        data: { activo: false },
      });
      expect(await codigos()).toEqual([]);
    });

    it('va de a una página', async () => {
      const { id } = await crear('Yogur');
      await cargar(
        id,
        Object.fromEntries(
          Array.from({ length: 20 }, (_, i) => [`L${i}`, [i, 1]]),
        ),
      );
      await conLotes('Pan', { ULTIMO: [25, 1] });
      const segunda = await listar(dueno, '?pagina=9');
      expect(segunda).toMatchObject({ total: 21, pagina: 2, paginas: 2 });
      expect(segunda.lotes.map((l) => l.codigo)).toEqual(['ULTIMO']);
    });
  });

  it('un lote vencido se da de baja como merma y sale del listado', async () => {
    const yogur = await conLotes('Yogur', { A: [-3, 5], B: [-1, 2] });
    const [, lote] = (await listar()).lotes;
    const baja = (cantidad: number) =>
      como(dueno).post('/stock/mermas', {
        sucursalId: lote.sucursalId,
        tipo: 'VENCIDO',
        productos: [{ productoId: lote.productoId, cantidad, loteId: lote.id }],
      });
    await baja(2).expect(204);
    expect(await codigos()).toEqual(['A']);
    const merma = await prisma.movimientoStock.findFirstOrThrow({
      where: { productoId: yogur, tipo: 'MERMA' },
    });
    expect(merma.motivo).toBe('VENCIDO');
    // Otra persona ya lo había dado de baja.
    expect((await baja(2).expect(409)).body.codigo).toBe('LOTE_INSUFICIENTE');
  });

  describe('los avisos', () => {
    it('avisa una vez al entrar en los días de anticipación y otra al vencer', async () => {
      await conLotes('Yogur', { A: [32, 5] });
      await pasar(1);
      expect(await avisos()).toEqual([]);
      await pasar(2);
      await pasar(2);
      await pasar(20);
      expect(await avisos()).toEqual([
        {
          titulo: 'Yogur vence en 30 días',
          mensaje: `Lote A, vence el ${dia(32)}. Stock: 5 unidades.`,
          sucursal: 'Casa central',
        },
      ]);
      // El día del vencimiento todavía sirve.
      await pasar(32);
      expect(await avisos()).toHaveLength(1);
      await pasar(33);
      await pasar(34);
      expect(await titulos()).toEqual([
        'Yogur vence en 30 días',
        'Yogur venció',
      ]);
    });

    it('junta los de cada sucursal en un aviso', async () => {
      const yogur = await conLotes('Yogur', {
        A: [1, 5],
        B: [3, 2],
        C: [-1, 1],
      });
      await cargar(yogur, { N: [0, 4] }, norte);
      await pasar();
      const recibidos = await avisos();
      expect(recibidos).toHaveLength(3);
      expect(recibidos).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            titulo: 'Yogur venció',
            sucursal: 'Casa central',
          }),
          {
            titulo: '2 lotes están por vencer',
            mensaje: `Yogur, lote A: ${dia(1)} (5 unidades); Yogur, lote B: ${dia(3)} (2 unidades)`,
            sucursal: 'Casa central',
          },
          expect.objectContaining({
            titulo: 'Yogur vence hoy',
            sucursal: 'Norte',
          }),
        ]),
      );
    });

    it('espera a las 9 de la empresa', async () => {
      await conLotes('Yogur', { A: [1, 5] });
      await pasar(0, '08:59');
      expect(await avisos()).toEqual([]);
      await pasar(0, '09:00');
      expect(await titulos()).toEqual(['Yogur vence mañana']);
    });

    it('no avisa de lo que no tiene stock ni de productos inactivos', async () => {
      const yogur = await conLotes('Yogur', { A: [1, 5] });
      const pan = await conLotes('Pan', { B: [1, 5] });
      await prisma.producto.update({
        where: { id: yogur },
        data: { activo: false },
      });
      await prisma.lote.updateMany({
        where: { productoId: pan },
        data: { cantidad: 0 },
      });
      await pasar();
      expect(await avisos()).toEqual([]);
    });

    it('le llega a quien ve el stock de esa sucursal', async () => {
      const encargado = await conRol('ENCARGADO', [norte]);
      const empleado = await conRol('EMPLEADO', [central]);
      await conLotes('Yogur', { A: [1, 5] });
      await pasar();
      expect(await titulos(encargado)).toEqual([]);
      expect(await titulos(empleado)).toEqual(['Yogur vence mañana']);
    });

    it('con dos servidores a la vez avisa una sola vez', async () => {
      await conLotes('Yogur', { A: [1, 5] });
      await Promise.all([pasar(), pasar(), pasar()]);
      expect(await titulos()).toEqual(['Yogur vence mañana']);
    });
  });

  // Las ventas son de MOD-03: van a pasar por acá con sinVencidos.
  describe('lo vencido no se puede vender', () => {
    const vender = (productoId: string, cantidad: number, loteId?: string) =>
      prisma.$transaction((tx) =>
        registrarMovimientos(tx, negocioId, {
          tipo: 'AJUSTE',
          sucursalId: central,
          usuarioId: null,
          sinVencidos: true,
          movimientos: [{ productoId, cantidad: -cantidad, loteId }],
        }),
      );
    const quedan = async (productoId: string) =>
      Object.fromEntries(
        (await prisma.lote.findMany({ where: { productoId } })).map((l) => [
          l.codigo,
          Number(l.cantidad),
        ]),
      );
    const rechazo = (venta: Promise<unknown>) =>
      venta.then(
        () => null,
        (e: { getResponse: () => object }) => e.getResponse(),
      );

    it('saltea lo vencido y descuenta lo que vence hoy', async () => {
      const id = await conLotes('Yogur', { V: [-1, 5], H: [0, 2], F: [9, 4] });
      await vender(id, 3);
      expect(await quedan(id)).toEqual({ V: 5, H: 0, F: 3 });
    });

    it('rechaza la venta si sin lo vencido no alcanza', async () => {
      const id = await conLotes('Yogur', { V: [-1, 5], F: [9, 4] });
      expect(await rechazo(vender(id, 6))).toMatchObject({
        codigo: 'LOTE_VENCIDO',
        message:
          'Yogur: sin vencer hay 4 unidades. Lo vencido no se puede vender',
      });
      // Tampoco si la empresa permite el stock negativo.
      await permitirNegativo();
      expect(await rechazo(vender(id, 6))).toMatchObject({
        codigo: 'LOTE_VENCIDO',
      });
      expect(await quedan(id)).toEqual({ V: 5, F: 4 });
    });

    it('rechaza un lote vencido aunque se lo elija', async () => {
      const id = await conLotes('Yogur', { V: [-1, 5], F: [9, 4] });
      const lote = await prisma.lote.findFirstOrThrow({
        where: { productoId: id, codigo: 'V' },
      });
      expect(await rechazo(vender(id, 1, lote.id))).toMatchObject({
        codigo: 'LOTE_VENCIDO',
      });
      expect(await quedan(id)).toEqual({ V: 5, F: 4 });
    });
  });
});
