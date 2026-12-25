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

describe('Mermas y consumo interno (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@mermas-e2e.test';
  const SUFIJO = ' mermas-e2e';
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
  const registrar = (
    productos: [string, unknown][],
    {
      token = dueno,
      ...datos
    }: { token?: string; [campo: string]: unknown } = {},
  ) =>
    servidor()
      .post('/api/stock/mermas')
      .set('Authorization', `Bearer ${token}`)
      .send({
        sucursalId: central,
        tipo: 'ROTURA',
        productos: productos.map(([productoId, cantidad]) => ({
          productoId,
          cantidad,
        })),
        ...datos,
      });
  const totales = (filtros: object = {}, token = dueno) =>
    servidor()
      .get('/api/stock/mermas')
      .query(filtros)
      .set('Authorization', `Bearer ${token}`);
  const stockDe = async (productoId: string, sucursalId = central) => {
    const { cantidad } = await prisma.stock.findUniqueOrThrow({
      where: { productoId_sucursalId: { productoId, sucursalId } },
    });
    return Number(cantidad);
  };
  const mermas = () =>
    prisma.movimientoStock.findMany({
      where: { negocioId, tipo: 'MERMA' },
      orderBy: { creadoEn: 'asc' },
    });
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

  describe('registro', () => {
    it('descuenta el stock y guarda el tipo y el costo del momento', async () => {
      const yerba = await crear('Yerba', 10, { precioCosto: 60.5 });
      const te = await crear('Té', 5);
      const res = await registrar(
        [
          [yerba, 3],
          [te, 1],
        ],
        { tipo: 'VENCIDO', observacion: '  Góndola 2 ' },
      );
      expect(res.status).toBe(204);
      expect([await stockDe(yerba), await stockDe(te)]).toEqual([7, 4]);
      // Un costo nuevo no cambia lo que ya se perdió.
      await prisma.producto.update({
        where: { id: yerba },
        data: { precioCosto: 90 },
      });
      const guardadas = await mermas();
      expect(guardadas).toHaveLength(2);
      const porProducto = new Map(guardadas.map((m) => [m.productoId, m]));
      expect(porProducto.get(yerba)).toMatchObject({
        motivo: 'VENCIDO',
        observacion: 'Góndola 2',
        autor: 'dueno',
        sucursalId: central,
      });
      expect(Number(porProducto.get(yerba)!.cantidad)).toBe(-3);
      expect(Number(porProducto.get(yerba)!.stockResultante)).toBe(7);
      expect(Number(porProducto.get(yerba)!.costoUnitario)).toBe(60.5);
      expect(porProducto.get(te)!.costoUnitario).toBeNull();
    });

    it('queda en el registro de actividad, sin el costo', async () => {
      const yerba = await crear('Yerba', 10, { precioCosto: 60 });
      await registrar([[yerba, 3]], { tipo: 'ROBO' });
      const registro = await prisma.auditoria.findFirstOrThrow({
        where: { negocioId, accion: 'stock.registrar_merma' },
      });
      expect(registro).toMatchObject({ entidad: 'Yerba', entidadId: yerba });
      const { nombre } = await prisma.sucursal.findUniqueOrThrow({
        where: { id: central },
      });
      expect(registro.cambios).toEqual([
        { campo: 'sucursales', antes: null, despues: [nombre] },
        { campo: 'stock', antes: 10, despues: 7 },
        { campo: 'motivo', antes: null, despues: 'ROBO' },
      ]);
    });

    it.each(['NO_PERMITIR', 'PERMITIR_CON_AVISO'] as const)(
      'con la regla %s, rechaza lo que supera el stock y no mueve ninguno',
      async (stockNegativo) => {
        await prisma.negocio.update({
          where: { id: negocioId },
          data: { stockNegativo },
        });
        const yerba = await crear('Yerba', 10);
        const te = await crear('Té', 2);
        const res = await registrar([
          [yerba, 1],
          [te, 3],
        ]);
        expect(res.status).toBe(409);
        expect(res.body).toMatchObject({
          codigo: 'STOCK_INSUFICIENTE',
          faltantes: [{ productoId: te, disponible: '2' }],
          message: expect.stringContaining('Té (hay 2)'),
        });
        expect([await stockDe(yerba), await stockDe(te)]).toEqual([10, 2]);
        expect(await mermas()).toEqual([]);
        // Justo lo que hay, sí.
        expect((await registrar([[te, 2]])).status).toBe(204);
        expect((await registrar([[te, 1]])).status).toBe(409);
      },
    );

    it('a la vez, no se pierde más de lo que hay', async () => {
      const yerba = await crear('Yerba', 5);
      const respuestas = await Promise.all(
        [1, 2, 3, 4].map(() => registrar([[yerba, 2]])),
      );
      expect(respuestas.map((r) => r.status).toSorted((a, b) => a - b)).toEqual(
        [204, 204, 409, 409],
      );
      expect(await stockDe(yerba)).toBe(1);
    });

    it('rechaza lo que no es válido', async () => {
      const yerba = await crear('Yerba', 5);
      const casos: [[string, unknown][], Record<string, unknown>, string][] = [
        [[], {}, 'al menos un producto'],
        [[[yerba, 0]], {}, 'mayor que 0'],
        [[[yerba, -1]], {}, 'mayor que 0'],
        [[[yerba, '1']], {}, 'tiene que ser un número'],
        [[[yerba, 1.5]], {}, 'Yerba: Este producto se maneja por unidad'],
        [
          [
            [yerba, 1],
            [yerba, 1],
          ],
          {},
          'repetido',
        ],
        // Es de los ajustes.
        [[[yerba, 1]], { tipo: 'DEVOLUCION' }, 'Elegí el tipo de merma'],
        [[[yerba, 1]], { tipo: undefined }, 'Elegí el tipo de merma'],
        [[[yerba, 1]], { observacion: 'x'.repeat(301) }, 'hasta 300'],
      ];
      for (const [productos, datos, mensaje] of casos) {
        const res = await registrar(productos, datos);
        expect(res.status).toBe(400);
        expect([res.body.message].flat().join()).toContain(mensaje);
      }
      expect(await stockDe(yerba)).toBe(5);
    });

    it('un producto inactivo o de otra empresa no se encuentra', async () => {
      const yerba = await crear('Yerba', 5);
      await prisma.producto.update({
        where: { id: yerba },
        data: { activo: false },
      });
      expect((await registrar([[yerba, 1]])).status).toBe(404);
      const te = await crear('Té', 5);
      const otro = await ingresar('otro');
      const ajeno = await crearEmpresa(otro, 'Kiosco');
      await prisma.suscripcion.update({
        where: { negocioId: ajeno },
        data: { plan: { connect: { codigo: 'COMPLETO' } } },
      });
      const suya = await prisma.sucursal.findFirstOrThrow({
        where: { negocioId: ajeno },
      });
      const enLaSuya = { token: otro, sucursalId: suya.id };
      expect((await registrar([[te, 1]], enLaSuya)).status).toBe(404);
      expect((await registrar([[te, 1]], { token: otro })).status).toBe(403);
      expect(await stockDe(te)).toBe(5);
    });

    it('solo en las sucursales donde trabaja y con un plan que las incluya', async () => {
      const yerba = await crear('Yerba', 5);
      const norte = await crearSucursal('Norte');
      await sumar(yerba, 5, norte);
      const { token } = await conRol('ENCARGADO', [norte]);
      const ajena = await registrar([[yerba, 1]], { token });
      expect(ajena.body.codigo).toBe('SIN_ACCESO_SUCURSAL');
      const propia = await registrar([[yerba, 1]], {
        token,
        sucursalId: norte,
      });
      expect(propia.status).toBe(204);
      await cambiarPlan('BASICO');
      const sinPlan = await registrar([[yerba, 1]]);
      expect(sinPlan.status).toBe(403);
      expect(sinPlan.body.codigo).toBe('FUNCION_NO_INCLUIDA');
      expect((await totales()).body.codigo).toBe('FUNCION_NO_INCLUIDA');
    });

    it('busca los productos con lo que hay en la sucursal', async () => {
      await crear('Yerba suave', 0);
      const fuerte = await crear('Yerba fuerte', 5);
      await crear('Té', 5);
      const res = await servidor()
        .get('/api/stock/mermas/productos')
        .query({ sucursalId: central, buscar: 'yerba' })
        .set('Authorization', `Bearer ${dueno}`)
        .expect(200);
      expect(res.body).toHaveLength(2);
      expect(res.body[0]).toMatchObject({ id: fuerte, cantidad: '5' });
    });

    it('en el historial figura con su tipo, y no se ve el costo', async () => {
      const yerba = await crear('Yerba', 5, { precioCosto: 60 });
      await registrar([[yerba, 1]], { tipo: 'CONSUMO_INTERNO' });
      const res = await servidor()
        .get('/api/stock/movimientos')
        .query({ tipo: 'MERMA' })
        .set('Authorization', `Bearer ${dueno}`)
        .expect(200);
      expect(res.body.movimientos).toHaveLength(1);
      expect(res.body.movimientos[0]).toMatchObject({
        tipo: 'MERMA',
        motivo: 'CONSUMO_INTERNO',
        cantidad: '-1',
      });
      expect(JSON.stringify(res.body)).not.toMatch(/costo/i);
    });
  });

  describe('totales', () => {
    it('sin mermas da cero', async () => {
      const res = await totales().expect(200);
      expect(res.body).toEqual({
        total: { cantidades: [], importe: '0', sinCosto: 0 },
        porTipo: [],
        porSucursal: [],
      });
    });

    it('suma unidades e importe, por tipo y por sucursal', async () => {
      const norte = await crearSucursal('Norte');
      const yerba = await crear('Yerba', 10, { precioCosto: 60 });
      const queso = await crear('Queso', 4, {
        unidadMedida: 'KG',
        precioVenta: 2000,
        precioCosto: 1000.5,
      });
      const te = await crear('Té', 5);
      await sumar(yerba, 10, norte);
      await registrar([
        [yerba, 2],
        [queso, 0.25],
      ]);
      await registrar([[te, 1]], { tipo: 'ROBO' });
      await registrar([[yerba, 3]], { tipo: 'ROBO', sucursalId: norte });

      const { body } = await totales().expect(200);
      // 0,25 kg a 1000,50 son 250,13.
      expect(body.total).toEqual({
        cantidades: [
          { unidadMedida: 'UNIDAD', cantidad: '6' },
          { unidadMedida: 'KG', cantidad: '0.25' },
        ],
        importe: '550.13',
        sinCosto: 1,
      });
      expect(body.porTipo).toEqual([
        {
          tipo: 'ROTURA',
          cantidades: [
            { unidadMedida: 'UNIDAD', cantidad: '2' },
            { unidadMedida: 'KG', cantidad: '0.25' },
          ],
          importe: '370.13',
          sinCosto: 0,
        },
        {
          tipo: 'ROBO',
          cantidades: [{ unidadMedida: 'UNIDAD', cantidad: '4' }],
          importe: '180',
          sinCosto: 1,
        },
      ]);
      expect(
        (body.porSucursal as { id: string; importe: string }[]).map((s) => [
          s.id,
          s.importe,
        ]),
      ).toEqual([
        [central, '370.13'],
        [norte, '180'],
      ]);

      const deNorte = await totales({ sucursal: norte }).expect(200);
      expect(deNorte.body.total.importe).toBe('180');
      const robos = await totales({ tipo: 'ROBO' }).expect(200);
      expect(robos.body.total.cantidades).toEqual([
        { unidadMedida: 'UNIDAD', cantidad: '4' },
      ]);
    });

    it('filtra por los días de la empresa, completos', async () => {
      const yerba = await crear('Yerba', 10, { precioCosto: 10 });
      await registrar([[yerba, 1]]);
      const { zonaHoraria } = await prisma.negocio.findUniqueOrThrow({
        where: { id: negocioId },
      });
      expect(zonaHoraria).toBe('America/Argentina/Buenos_Aires');
      // Las 23:30 del 10 de marzo en Argentina.
      await prisma.movimientoStock.updateMany({
        where: { negocioId, tipo: 'MERMA' },
        data: { creadoEn: new Date('2026-03-11T02:30:00Z') },
      });
      const importe = async (filtros: object) =>
        (await totales(filtros).expect(200)).body.total.importe as string;
      expect(await importe({ desde: '2026-03-10', hasta: '2026-03-10' })).toBe(
        '10',
      );
      expect(await importe({ desde: '2026-03-11' })).toBe('0');
      expect(await importe({ hasta: '2026-03-09' })).toBe('0');
      await totales({ desde: '2026-02-30' }).expect(400);
    });

    it('no cuenta los ajustes ni lo de otras sucursales, y sin permiso no muestra el costo', async () => {
      const norte = await crearSucursal('Norte');
      const yerba = await crear('Yerba', 10, { precioCosto: 60 });
      await sumar(yerba, 10, norte);
      await registrar([[yerba, 2]]);
      await registrar([[yerba, 3]], { sucursalId: norte });
      await servidor()
        .post('/api/stock/ajustes')
        .set('Authorization', `Bearer ${dueno}`)
        .send({
          sucursalId: norte,
          productoId: yerba,
          operacion: 'RESTAR',
          cantidad: 1,
          stockActual: 7,
          motivo: 'OTRO',
        })
        .expect(200);
      const { token, rolId } = await conRol('ENCARGADO', [norte]);
      const conCosto = await totales({}, token).expect(200);
      expect(conCosto.body.total).toEqual({
        cantidades: [{ unidadMedida: 'UNIDAD', cantidad: '3' }],
        importe: '180',
        sinCosto: 0,
      });
      await totales({ sucursal: central }, token).expect(403);

      await prisma.rolPermiso.deleteMany({
        where: { rolId, permiso: { codigo: 'costos.ver' } },
      });
      const sinCosto = await totales({}, token).expect(200);
      expect(sinCosto.body.total).toEqual({
        cantidades: [{ unidadMedida: 'UNIDAD', cantidad: '3' }],
      });
      expect(JSON.stringify(sinCosto.body)).not.toMatch(/importe|costo/i);
    });
  });
});
