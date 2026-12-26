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

describe('Edición de productos (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@edicion-productos-e2e.test';
  const SUFIJO = ' edicion-productos-e2e';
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
  const quitarPermiso = (clave: ClaveRol, codigo: string) =>
    prisma.rolPermiso.deleteMany({
      where: { negocioId, rol: { clave }, permiso: { codigo } },
    });
  type Producto = {
    id: string;
    sku: string;
    actualizadoEn: string;
    variantes: { id: string; variante: string; sku: string }[];
  };
  const abrir = async (id: string, token = dueno) =>
    (
      await servidor()
        .get(`/api/productos/${id}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200)
    ).body;
  const alta = async (datos: object = {}): Promise<Producto> => {
    const { body } = await crear({ ...YERBA, ...datos }).expect(201);
    return abrir(body.id);
  };
  // Con lo obligatorio y la versión que se abrió, salvo que se indique otra cosa.
  const editar = (producto: Producto, cambios: object = {}, token = dueno) =>
    servidor()
      .patch(`/api/productos/${producto.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ ...YERBA, actualizadoEn: producto.actualizadoEn, ...cambios });
  const cargarStock = async (productoId: string, cantidad = 5) => {
    const { id: sucursalId } = await prisma.sucursal.findFirstOrThrow({
      where: { negocioId },
    });
    return servidor()
      .post('/api/stock/ajustes')
      .set('Authorization', `Bearer ${dueno}`)
      .send({
        sucursalId,
        productoId,
        operacion: 'FIJAR',
        cantidad,
        motivo: 'OTRO',
        stockActual: 0,
      });
  };
  const registros = () =>
    prisma.auditoria.findMany({
      where: { negocioId, accion: 'producto.editar' },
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

  it('cambia los datos, sin espacios de más, y los devuelve', async () => {
    const producto = await alta({
      codigosBarras: ['7790001'],
      alicuotaIva: 21,
    });
    const { body } = await editar(producto, {
      nombre: ' Yerba suave ',
      unidadMedida: 'KG',
      precioVenta: 150.5,
      precioCosto: 90,
      sku: ' YER ',
      codigosBarras: ['7790002'],
      descripcion: 'Molida',
      alicuotaIva: 10.5,
    }).expect(200);
    expect(body).toMatchObject({
      nombre: 'Yerba suave',
      unidadMedida: 'KG',
      precioVenta: '150.5',
      precioCosto: '90',
      sku: 'YER',
      codigosBarras: ['7790002'],
      descripcion: 'Molida',
      alicuotaIva: '10.5',
      activo: true,
    });
    expect(body.actualizadoEn).not.toBe(producto.actualizadoEn);
    expect(await abrir(producto.id)).toEqual(body);
  });

  it('lo que no viene queda como estaba, y null lo borra', async () => {
    const datos = {
      sku: 'YER',
      codigosBarras: ['7790001'],
      descripcion: 'Molida',
      precioCosto: 90,
      alicuotaIva: 21,
    };
    const producto = await alta(datos);
    const { body } = await editar(producto).expect(200);
    expect(body).toMatchObject({
      sku: 'YER',
      codigosBarras: ['7790001'],
      descripcion: 'Molida',
      precioCosto: '90',
      alicuotaIva: '21',
    });
    const vacio = await editar(body, {
      sku: '',
      codigosBarras: [],
      descripcion: '',
      precioCosto: null,
      alicuotaIva: null,
    }).expect(200);
    expect(vacio.body).toMatchObject({
      sku: 'P-00001',
      codigosBarras: [],
      descripcion: null,
      precioCosto: null,
      alicuotaIva: null,
    });
  });

  it.each([
    [{ nombre: ' ' }, 'El nombre del producto es obligatorio'],
    [{ unidadMedida: 'CAJA' }, 'Elegí la unidad de medida'],
    [{ precioVenta: -1 }, 'El precio de venta tiene que ser un número'],
    [{ precioCosto: -0.01 }, 'El costo tiene que ser un número'],
    [{ alicuotaIva: 20 }, 'Elegí una alícuota de IVA de la lista'],
    [{ codigosBarras: ['77 90'] }, 'no puede tener espacios'],
    [{ actualizadoEn: undefined }, 'Falta la versión del producto'],
    // El stock cambia solo con movimientos.
    [{ stock: 5 }, 'stock should not exist'],
  ])('valida como el alta: %o', async (cambio, mensaje) => {
    const producto = await alta();
    const res = await editar(producto, { nombre: 'Otro', ...cambio }).expect(
      400,
    );
    expect(res.body.message.join()).toContain(mensaje);
    expect(await abrir(producto.id)).toEqual(producto);
  });

  it('el SKU y el código no pueden ser los de otro; los propios, sí', async () => {
    await alta({ nombre: 'Té', sku: 'TE', codigosBarras: ['1'] });
    const producto = await alta({ sku: 'YER', codigosBarras: ['2'] });
    const sku = await editar(producto, { sku: 'te' }).expect(409);
    expect(sku.body).toMatchObject({
      codigo: 'SKU_REPETIDO',
      message: 'Ese SKU ya lo usa "Té"',
    });
    const codigo = await editar(producto, { codigosBarras: ['1'] }).expect(409);
    expect(codigo.body.codigo).toBe('CODIGO_BARRAS_REPETIDO');
    await editar(producto, { sku: 'yer', codigosBarras: ['2'] }).expect(200);
  });

  it('un inactivo se puede editar aunque otro haya tomado su código', async () => {
    const producto = await alta({ codigosBarras: ['1'] });
    await prisma.producto.update({
      where: { id: producto.id },
      data: { activo: false },
    });
    await alta({ nombre: 'Té', codigosBarras: ['1'] });
    const abierto = await abrir(producto.id);
    await editar(abierto, { nombre: 'Yerba 2', codigosBarras: ['1'] }).expect(
      200,
    );
  });

  it('suma y quita códigos; sin mandarlos, quedan como estaban', async () => {
    const producto = await alta({ codigosBarras: ['A', 'B'] });
    const { body } = await editar(producto, {
      codigosBarras: ['B', 'C', '7790895000997'],
    }).expect(200);
    expect([...body.codigosBarras].sort()).toEqual(['7790895000997', 'B', 'C']);
    const igual = await editar(body, { nombre: 'Yerba 2' }).expect(200);
    expect(igual.body.codigosBarras).toEqual(body.codigosBarras);
    const [registro] = await registros();
    expect(registro.cambios).toEqual([
      {
        campo: 'codigoBarras',
        antes: ['A', 'B'],
        despues: ['7790895000997', 'B', 'C'],
      },
    ]);

    const te = await alta({ nombre: 'Té' });
    const ocupado = await editar(te, { codigosBarras: ['Z', 'C'] }).expect(409);
    expect(ocupado.body.message).toContain('código de barras C ya lo usa');
  });

  it('controla el verificador solo de los códigos que se suman', async () => {
    const producto = await alta();
    // Cargado antes de que se controlara.
    await prisma.codigoBarras.create({
      data: { negocioId, productoId: producto.id, codigo: '7790895000990' },
    });
    const abierto = await abrir(producto.id);
    const { body } = await editar(abierto, {
      codigosBarras: ['7790895000990', 'A'],
    }).expect(200);
    const res = await editar(body, {
      codigosBarras: ['7790895000990', 'A', '7790895000991'],
    }).expect(400);
    expect(res.body).toMatchObject({ codigo: 'CODIGO_BARRAS_INVALIDO' });
    expect(res.body.message).toContain('7790895000991');
  });

  it('asigna, cambia y quita la categoría', async () => {
    const { id: categoriaId } = await prisma.categoria.create({
      data: { negocioId, nombre: 'Almacén' },
    });
    const producto = await alta();
    const con = await editar(producto, { categoriaId }).expect(200);
    expect(con.body.categoria).toMatchObject({ nombre: 'Almacén' });
    const igual = await editar(con.body).expect(200);
    expect(igual.body.categoria.id).toBe(categoriaId);
    const sin = await editar(igual.body, { categoriaId: '' }).expect(200);
    expect(sin.body.categoria).toBeNull();
    await prisma.categoria.delete({ where: { id: categoriaId } });
    await editar(sin.body, { categoriaId }).expect(409);
  });

  describe('si otra persona lo modificó', () => {
    it('avisa y no pisa sus cambios', async () => {
      const producto = await alta();
      await editar(producto, { precioVenta: 200 }).expect(200);
      const res = await editar(producto, { nombre: 'Mía' }).expect(409);
      expect(res.body.codigo).toBe('PRODUCTO_CAMBIO');
      const actual = await abrir(producto.id);
      expect(actual).toMatchObject({ nombre: 'Yerba', precioVenta: '200' });
      // Ya avisado, con la versión nueva se puede guardar.
      await editar(actual, { nombre: 'Mía' }).expect(200);
    });

    it('de dos ediciones a la vez entra una sola', async () => {
      const producto = await alta();
      const res = await Promise.all([
        editar(producto, { nombre: 'A' }),
        editar(producto, { nombre: 'B' }),
      ]);
      expect(res.map((r) => r.status).sort((a, b) => a - b)).toEqual([
        200, 409,
      ]);
    });

    it('mover el stock mientras tanto no molesta', async () => {
      const producto = await alta();
      await cargarStock(producto.id).then((r) => expect(r.status).toBe(200));
      await editar(producto, { nombre: 'Otra' }).expect(200);
    });
  });

  describe('unidad de medida (HU-02-08)', () => {
    it('con movimientos no cambia; lo demás sí, y los movimientos quedan igual', async () => {
      const producto = await alta();
      expect(producto).toMatchObject({ tieneMovimientos: false });
      await cargarStock(producto.id);
      const guardados = () =>
        prisma.movimientoStock.findMany({ where: { negocioId } });
      const antes = await guardados();
      expect(antes).toHaveLength(1);
      expect(await abrir(producto.id)).toMatchObject({
        tieneMovimientos: true,
      });

      const res = await editar(producto, { unidadMedida: 'KG' }).expect(409);
      expect(res.body.codigo).toBe('UNIDAD_CON_MOVIMIENTOS');
      await editar(producto, { nombre: 'Otra', precioVenta: 1 }).expect(200);
      expect(await guardados()).toEqual(antes);
      const [stock] = await prisma.stock.findMany({
        where: { productoId: producto.id },
      });
      expect(Number(stock.cantidad)).toBe(5);
    });

    it('un movimiento en una variante también la deja fija', async () => {
      const producto = await alta({
        variantes: {
          atributos: ['Talle'],
          combinaciones: [{ valores: ['M'] }],
        },
      });
      await cargarStock(producto.variantes[0].id);
      expect(await abrir(producto.id)).toMatchObject({
        tieneMovimientos: true,
      });
      await editar(producto, { unidadMedida: 'KG' }).expect(409);
    });

    it('no pasa a enteros si el mínimo tiene decimales', async () => {
      const producto = await alta({ unidadMedida: 'KG' });
      const minimo = (valor: number) =>
        prisma.stock.updateMany({
          where: { productoId: producto.id },
          data: { minimo: valor },
        });
      await minimo(0.5);
      const res = await editar(producto).expect(409);
      expect(res.body.codigo).toBe('UNIDAD_CON_LIMITES');
      await editar(producto, { unidadMedida: 'LITRO' }).expect(200);
      await minimo(2);
      await editar(await abrir(producto.id)).expect(200);
    });

    it('a la vez que un movimiento, nunca queda una cantidad inválida', async () => {
      for (let i = 0; i < 5; i++) {
        const producto = await alta({ unidadMedida: 'KG', sku: `R-${i}` });
        const [edicion, movimiento] = await Promise.all([
          editar(producto),
          cargarStock(producto.id, 0.5),
        ]);
        expect([
          [200, 400],
          [409, 200],
        ]).toContainEqual([edicion.status, movimiento.status]);
      }
    });
  });

  describe('permisos', () => {
    it('el Encargado puede; el Empleado, no; otra empresa no lo encuentra', async () => {
      const producto = await alta();
      await editar(producto, {}, await conRol('EMPLEADO')).expect(403);
      await editar(producto, {}, await conRol('ENCARGADO')).expect(200);

      const otro = await registrar('otro');
      await crearEmpresa(otro, 'Kiosco');
      await editar(producto, {}, otro).expect(404);
      await servidor()
        .get(`/api/productos/${producto.id}`)
        .set('Authorization', `Bearer ${otro}`)
        .expect(404);
    });

    it('sin permiso para ver costos no lo ve, no lo cambia ni lo borra', async () => {
      const producto = await alta({ precioCosto: 50 });
      const token = await conRol('ENCARGADO');
      await quitarPermiso('ENCARGADO', 'costos.ver');
      expect(await abrir(producto.id, token)).not.toHaveProperty('precioCosto');
      await editar(producto, { precioCosto: 1 }, token).expect(403);
      await editar(producto, { precioCosto: null }, token).expect(403);
      const { body } = await editar(producto, {}, token).expect(200);
      expect(body).not.toHaveProperty('precioCosto');
      expect(await abrir(producto.id)).toMatchObject({ precioCosto: '50' });
    });

    it('sin permiso para cambiar precios, cambia lo demás', async () => {
      const producto = await alta({
        variantes: {
          atributos: ['Talle'],
          combinaciones: [
            { valores: ['M'] },
            { valores: ['L'], precioVenta: 120 },
          ],
        },
      });
      const [{ id: m }, { id: l }] = producto.variantes;
      const token = await conRol('ENCARGADO');
      await quitarPermiso('ENCARGADO', 'precios.editar');
      for (const cambios of [
        { precioVenta: 101 },
        { variantes: [{ id: m, precioVenta: 90 }, { id: l }] },
        // Aunque valga lo mismo: deja de seguir al del producto.
        { variantes: [{ id: m, precioVenta: 100 }, { id: l }] },
        { variantes: [{ id: m }, { id: l, precioVenta: null }] },
      ]) {
        const { body } = await editar(producto, cambios, token).expect(403);
        expect(body.permiso).toBe('precios.editar');
      }
      const { body } = await editar(
        producto,
        {
          nombre: 'Remera',
          precioCosto: 60,
          variantes: [
            { id: m, precioVenta: null },
            { id: l, precioVenta: 120 },
          ],
        },
        token,
      ).expect(200);
      expect(body).toMatchObject({ nombre: 'Remera', precioCosto: '60' });
    });
  });

  describe('precio por debajo del costo', () => {
    it('se rechaza hasta que se confirma, por el precio o por el costo', async () => {
      const producto = await alta({ precioCosto: 80 });
      for (const cambios of [{ precioVenta: 79.99 }, { precioCosto: 101 }]) {
        const { body } = await editar(producto, cambios).expect(409);
        expect(body.codigo).toBe('PRECIO_BAJO_COSTO');
      }
      expect(await abrir(producto.id)).toMatchObject({
        precioVenta: '100',
        precioCosto: '80',
      });
      const { body } = await editar(producto, {
        precioVenta: 70,
        aunqueBajoCosto: true,
      }).expect(200);
      expect(body.precioVenta).toBe('70');
    });

    it('si ya estaba así y no cambió, no frena la edición', async () => {
      const producto = await alta({ precioCosto: 150, aunqueBajoCosto: true });
      const { body } = await editar(producto, {
        nombre: 'Yerba suave',
        precioCosto: 150,
      }).expect(200);
      await editar(body, { precioVenta: 110 }).expect(409);
    });

    it('con variantes, solo las que cambian y quedan por debajo', async () => {
      const producto = await alta({
        precioCosto: 80,
        aunqueBajoCosto: true,
        variantes: {
          atributos: ['Talle'],
          combinaciones: [
            { valores: ['S'], precioVenta: 50 },
            { valores: ['M'] },
            { valores: ['L'], precioVenta: 120 },
          ],
        },
      });
      const { body } = await editar(producto, { precioVenta: 70 }).expect(409);
      expect(body.variantes).toEqual(['M']);
      const costo = await editar(producto, { precioCosto: 110 }).expect(409);
      expect(costo.body.variantes).toEqual(['S', 'M']);
      await editar(producto, { nombre: 'Remera' }).expect(200);
    });

    it('a quien no ve los costos no se le dice', async () => {
      const producto = await alta({ precioCosto: 80 });
      const token = await conRol('ENCARGADO');
      await quitarPermiso('ENCARGADO', 'costos.ver');
      await editar(producto, { precioVenta: 70 }, token).expect(200);
    });
  });

  it('un id que no existe, que no es válido o de una variante responde 404', async () => {
    const producto = await alta({
      variantes: { atributos: ['Talle'], combinaciones: [{ valores: ['M'] }] },
    });
    for (const id of [randomUUID(), 'x', producto.variantes[0].id]) {
      await editar({ ...producto, id }).expect(404);
    }
  });

  describe('variantes', () => {
    const conVariantes = (combinaciones: object[], datos: object = {}) =>
      alta({
        ...datos,
        variantes: { atributos: ['Talle'], combinaciones },
      });
    const M = { valores: ['M'], sku: 'M', codigosBarras: ['1'] };
    const L = {
      valores: ['L'],
      sku: 'L',
      codigosBarras: ['2'],
      precioVenta: 120,
    };

    it('repiten los datos del producto, y el precio solo si no tienen uno propio', async () => {
      const producto = await conVariantes([M, L], { precioCosto: 50 });
      const { body } = await editar(producto, {
        nombre: 'Remera',
        unidadMedida: 'METRO',
        precioVenta: 200,
        precioCosto: 70,
        alicuotaIva: 21,
        descripcion: 'De algodón',
      }).expect(200);
      expect(body.variantes).toMatchObject([
        { sku: 'M', precioVenta: '200', precioPropio: false },
        { sku: 'L', precioVenta: '120', precioPropio: true },
      ]);
      const guardadas = await prisma.producto.findMany({
        where: { productoPadreId: producto.id },
      });
      for (const v of guardadas) {
        expect(v).toMatchObject({
          nombre: 'Remera',
          unidadMedida: 'METRO',
          descripcion: null,
        });
        expect(Number(v.precioCosto)).toBe(70);
        expect(Number(v.alicuotaIva)).toBe(21);
      }
    });

    it('vienen los atributos y sus valores en orden, para duplicarlo', async () => {
      const { body } = await crear({
        ...YERBA,
        variantes: {
          atributos: ['Talle', 'Color'],
          combinaciones: [
            { valores: ['M', 'Rojo'] },
            { valores: ['S', 'Azul'], precioVenta: 120 },
          ],
        },
      }).expect(201);
      expect(await abrir(body.id)).toMatchObject({
        atributos: ['Talle', 'Color'],
        variantes: [
          { valores: ['M', 'Rojo'], precioPropio: false },
          { valores: ['S', 'Azul'], precioPropio: true },
        ],
      });
      expect(await abrir((await alta()).id)).toMatchObject({
        atributos: [],
        variantes: [],
      });
    });

    it('cambia lo propio de cada una; pueden pasarse el SKU y el código', async () => {
      const producto = await conVariantes([M, L]);
      const [{ id: m }, { id: l }] = producto.variantes;
      const { body } = await editar(producto, {
        variantes: [
          { id: m, sku: 'L', codigosBarras: ['2'], precioVenta: 90 },
          { id: l, sku: 'M', codigosBarras: ['1'], precioVenta: null },
        ],
      }).expect(200);
      expect(body.variantes).toMatchObject([
        {
          id: m,
          sku: 'L',
          codigosBarras: ['2'],
          precioVenta: '90',
          precioPropio: true,
        },
        {
          id: l,
          sku: 'M',
          codigosBarras: ['1'],
          precioVenta: '100',
          precioPropio: false,
        },
      ]);
    });

    it('un SKU vacío se vuelve a generar', async () => {
      const producto = await conVariantes([M, L], { sku: 'REM' });
      const { body } = await editar(producto, {
        sku: 'BUZO',
        variantes: producto.variantes.map(({ id }) => ({ id, sku: '' })),
      }).expect(200);
      expect(body.variantes.map((v: { sku: string }) => v.sku)).toEqual([
        'BUZO-M',
        'BUZO-L',
      ]);
    });

    it('dice en cuál se repite', async () => {
      await alta({ nombre: 'Té', sku: 'TE' });
      const producto = await conVariantes([M, L]);
      const [{ id: m }, { id: l }] = producto.variantes;
      const otro = await editar(producto, {
        variantes: [{ id: m }, { id: l, sku: 'TE' }],
      }).expect(409);
      expect(otro.body).toMatchObject({
        codigo: 'SKU_REPETIDO',
        combinacion: 1,
      });
      const entreSi = await editar(producto, {
        variantes: [{ id: m }, { id: l, codigosBarras: ['1'] }],
      }).expect(409);
      expect(entreSi.body).toMatchObject({
        codigo: 'CODIGO_BARRAS_REPETIDO',
        combinacion: 1,
      });
    });

    it('tienen que venir todas las del producto, y el código va en ellas', async () => {
      const producto = await conVariantes([M, L]);
      const simple = await alta();
      const [{ id: m }] = producto.variantes;
      for (const variantes of [
        [{ id: m }],
        [{ id: m }, { id: m }],
        [{ id: m }, { id: simple.id }],
      ]) {
        await editar(producto, { variantes }).expect(400);
      }
      await editar(simple, { variantes: [{ id: m }] }).expect(400);
      await editar(producto, { codigosBarras: ['9'] }).expect(400);
    });

    it('se editan aunque el plan ya no las incluya', async () => {
      const producto = await conVariantes([M]);
      await prisma.suscripcion.update({
        where: { negocioId },
        data: { plan: { connect: { codigo: 'BASICO' } } },
      });
      await editar(producto, { nombre: 'Remera' }).expect(200);
    });

    it('acepta cambiar 200 a la vez', async () => {
      const producto = await conVariantes(
        Array.from({ length: 200 }, (_, i) => ({ valores: [String(i)] })),
      );
      const skus = producto.variantes.map((v) => v.sku);
      const { body } = await editar(producto, {
        variantes: producto.variantes.map(({ id }, i) => ({
          id,
          // Cada una toma el de la siguiente.
          sku: skus[(i + 1) % skus.length],
          codigosBarras: [`77${i}`],
          precioVenta: i + 1,
        })),
      }).expect(200);
      expect(body.variantes[199]).toMatchObject({
        sku: skus[0],
        codigosBarras: ['77199'],
        precioVenta: '200',
      });
    });
  });

  describe('registro de actividad', () => {
    it('guarda solo lo que cambió, sin el costo', async () => {
      const producto = await alta({ codigosBarras: ['1'] });
      const { body } = await editar(producto, {
        precioVenta: 150,
        precioCosto: 70,
        codigosBarras: [],
      }).expect(200);
      await editar(body, { precioVenta: 150 }).expect(200);
      const lista = await registros();
      expect(lista).toHaveLength(1);
      expect(lista[0]).toMatchObject({
        entidadId: producto.id,
        entidad: 'Yerba',
        cambios: [
          { campo: 'codigoBarras', antes: ['1'], despues: null },
          { campo: 'precioVenta', antes: 100, despues: 150 },
        ],
      });
    });

    it('de las variantes, solo las que se cambiaron a mano', async () => {
      const producto = await alta({
        variantes: {
          atributos: ['Talle'],
          combinaciones: [{ valores: ['M'] }, { valores: ['L'] }],
        },
      });
      const [{ id: m }, { id: l }] = producto.variantes;
      await editar(producto, {
        precioVenta: 150,
        variantes: [{ id: m }, { id: l, precioVenta: 180 }],
      }).expect(200);
      expect(
        (await registros()).map(({ entidad, cambios }) => ({
          entidad,
          cambios,
        })),
      ).toEqual(
        expect.arrayContaining([
          {
            entidad: 'Yerba',
            cambios: [{ campo: 'precioVenta', antes: 100, despues: 150 }],
          },
          {
            entidad: 'Yerba (L)',
            cambios: [{ campo: 'precioVenta', antes: 100, despues: 180 }],
          },
        ]),
      );
      expect(await registros()).toHaveLength(2);
    });
  });
});
