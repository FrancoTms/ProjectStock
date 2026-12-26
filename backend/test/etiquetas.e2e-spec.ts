import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { cargarPlanes } from './../src/planes/cargar-planes.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import {
  simbologiaDe,
  verificadorCorrecto,
} from './../src/productos/codigos-barras.js';
import { barrasDe } from './../src/productos/etiquetas/barras.js';
import { borrarEmpresas } from './borrar-empresas.js';
import { borrarUsuarios } from './borrar-usuarios.js';
import { verificarCorreo } from './verificar-correo.js';

type Elegible = {
  id: string;
  nombre: string;
  variante: string | null;
  precioVenta: string;
  codigo: string | null;
};
type Producto = { id: string; variantes: { id: string }[] };

const CODIGO = '7791234567898';

describe('Etiquetas con código y precio (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@etiquetas-e2e.test';
  const SUFIJO = ' etiquetas-e2e';
  const password = 'Segura123';

  let dueno: string;
  let negocioId: string;

  const pedir = (
    metodo: 'get' | 'post' | 'patch',
    ruta: string,
    datos?: object,
    token = dueno,
  ) =>
    request(app.getHttpServer())
      [metodo](`/api${ruta}`)
      .set('Authorization', `Bearer ${token}`)
      .send(datos);
  const crear = async (nombre: string, datos: object = {}, token = dueno) =>
    (
      await pedir(
        'post',
        '/productos',
        { nombre, unidadMedida: 'UNIDAD', precioVenta: 100, ...datos },
        token,
      ).expect(201)
    ).body as Producto;
  const conTalles = () =>
    crear('Remera', {
      sku: 'REM',
      variantes: {
        atributos: ['Talle'],
        combinaciones: [{ valores: ['S'] }, { valores: ['M'] }],
      },
    });
  const buscar = async (filtro: string) =>
    (await pedir('get', `/productos/etiquetas/productos?${filtro}`).expect(200))
      .body as Elegible[];
  const generar = (productoIds: string[], token = dueno) =>
    pedir('post', '/productos/etiquetas/codigos', { productoIds }, token);
  const imprimir = (
    productos: [id: string, cantidad: number][],
    formato = 'A4_70X37',
  ) =>
    pedir('post', '/productos/etiquetas/pdf', {
      formato,
      productos: productos.map(([productoId, cantidad]) => ({
        productoId,
        cantidad,
      })),
    });
  // Las páginas del PDF y su tamaño, en puntos.
  const paginasDe = async (...pedido: Parameters<typeof imprimir>) => {
    const res = await imprimir(...pedido)
      .buffer()
      .parse((r, listo) => {
        const partes: Buffer[] = [];
        r.on('data', (parte: Buffer) => partes.push(parte));
        r.on('end', () => listo(null, Buffer.concat(partes)));
      })
      .expect(200)
      .expect('Content-Type', 'application/pdf');
    const pdf = (res.body as Buffer).toString('latin1');
    expect(pdf.startsWith('%PDF-')).toBe(true);
    return [...pdf.matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)].map(
      ([, ancho, alto]) => [
        Math.round(Number(ancho)),
        Math.round(Number(alto)),
      ],
    );
  };
  const cambiarPlan = (codigo: string) =>
    prisma.suscripcion.update({
      where: { negocioId },
      data: { plan: { connect: { codigo } } },
    });
  const conEmpresa = async (nombre: string) => {
    const email = `${nombre}${DOMINIO}`;
    const servidor = request(app.getHttpServer());
    await servidor
      .post('/api/auth/registro')
      .send({ nombre, email, password })
      .expect(201);
    await verificarCorreo(prisma, email);
    const { body } = await servidor
      .post('/api/auth/login')
      .send({ email, password })
      .expect(200);
    const token = body.token as string;
    const empresa = await pedir(
      'post',
      '/empresas',
      { nombre: `${nombre}${SUFIJO}`, plan: 'BASICO' },
      token,
    ).expect(201);
    return { token, id: empresa.body.id as string };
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
    ({ token: dueno, id: negocioId } = await conEmpresa('dueno'));
    await cambiarPlan('INTERMEDIO');
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  describe('elegir los productos', () => {
    it('trae los que se venden, con su precio y su código', async () => {
      const yerba = await crear('Yerba', { codigosBarras: [CODIGO, 'INT-1'] });
      const { id, variantes } = await conTalles();
      const viejo = await crear('Yerba vieja');
      await pedir('patch', `/productos/${viejo.id}/estado`, {
        activo: false,
      }).expect(200);

      expect(await buscar('buscar=yerba')).toEqual([
        {
          id: yerba.id,
          sku: 'P-00001',
          nombre: 'Yerba',
          variante: null,
          unidadMedida: 'UNIDAD',
          precioVenta: '100',
          codigo: CODIGO,
        },
      ]);
      const deLaRemera = await buscar(`producto=${id}`);
      expect(deLaRemera.map((p) => [p.id, p.variante, p.codigo])).toEqual([
        [variantes[0].id, 'S', null],
        [variantes[1].id, 'M', null],
      ]);
      expect(await buscar('buscar=REM')).toHaveLength(2);
    });

    it('encuentra lo que se escanea', async () => {
      const { id } = await crear('Yerba', { codigosBarras: [CODIGO] });
      await conTalles();
      const res = await pedir(
        'get',
        `/productos/etiquetas/por-codigo?codigo=${CODIGO}`,
      ).expect(200);
      expect(res.body).toMatchObject({ id, codigo: CODIGO });
      await pedir('get', '/productos/etiquetas/por-codigo?codigo=REM').expect(
        409,
      );
      await pedir('get', '/productos/etiquetas/por-codigo?codigo=X').expect(
        404,
      );
    });

    it('no toma el código de un bulto como el del producto suelto', async () => {
      const { id } = await crear('Gaseosa');
      await pedir('post', `/productos/${id}/presentaciones`, {
        nombre: 'Caja',
        unidades: 12,
        codigoBarras: CODIGO,
      }).expect(201);
      expect((await buscar(`producto=${id}`))[0].codigo).toBeNull();
    });
  });

  describe('generar códigos internos', () => {
    it('le da uno distinto a cada uno, válido y que se puede escanear', async () => {
      const { variantes } = await conTalles();
      const { id } = await crear('Pan');
      const ids = [id, ...variantes.map((v) => v.id)];
      const res = await generar(ids).expect(200);

      const codigos = (res.body as Elegible[]).map((p) => p.codigo!);
      expect(res.body.map((p: Elegible) => p.id)).toEqual(ids);
      expect(new Set(codigos).size).toBe(3);
      for (const codigo of codigos) {
        expect(codigo).toMatch(/^29\d{11}$/);
        expect(verificadorCorrecto(codigo)).toBe(true);
      }
      const encontrado = await pedir(
        'get',
        `/productos/etiquetas/por-codigo?codigo=${codigos[2]}`,
      ).expect(200);
      expect(encontrado.body.id).toBe(ids[2]);
    });

    it('no cambia el que ya tiene, aunque se pida dos veces a la vez', async () => {
      const yerba = await crear('Yerba', { codigosBarras: [CODIGO] });
      const pan = await crear('Pan');
      const respuestas = await Promise.all([
        generar([yerba.id, pan.id]),
        generar([yerba.id, pan.id]),
      ]);
      const [uno, otro] = respuestas.map((r) =>
        (r.body as Elegible[]).map((p) => p.codigo),
      );
      expect(uno).toEqual(otro);
      expect(uno[0]).toBe(CODIGO);
      expect(await prisma.codigoBarras.count({ where: { negocioId } })).toBe(2);
    });

    it('le suma uno al que tiene un código que no se puede imprimir', async () => {
      const { id } = await crear('Ñoquis', { codigosBarras: ['ÑOQUI'] });
      expect((await buscar(`producto=${id}`))[0].codigo).toBeNull();
      await generar([id]).expect(200);
      const { body } = await pedir('get', `/productos/${id}`);
      expect(body.codigosBarras).toHaveLength(2);
      expect(body.codigosBarras).toContain('ÑOQUI');
    });

    it('queda registrado y no lo pisa una edición que estaba abierta', async () => {
      const { id, variantes } = await conTalles();
      const { body: abierto } = await pedir('get', `/productos/${id}`);
      const res = await generar([variantes[0].id]).expect(200);

      const edicion = await pedir('patch', `/productos/${id}`, {
        nombre: 'Remera',
        unidadMedida: 'UNIDAD',
        precioVenta: 100,
        actualizadoEn: abierto.actualizadoEn,
      }).expect(409);
      expect(edicion.body.codigo).toBe('PRODUCTO_CAMBIO');
      const registro = await prisma.auditoria.findFirstOrThrow({
        where: { negocioId, entidadId: variantes[0].id },
      });
      expect(registro).toMatchObject({
        accion: 'producto.editar',
        entidad: 'Remera (S)',
        cambios: [
          { campo: 'codigoBarras', antes: null, despues: [res.body[0].codigo] },
        ],
      });
    });

    it('rechaza los que no se venden y los de otra empresa', async () => {
      const { id } = await conTalles();
      const otra = await conEmpresa('otra');
      const ajeno = await crear('Ajeno', {}, otra.token);
      for (const productoId of [id, ajeno.id]) {
        const res = await generar([productoId]).expect(409);
        expect(res.body).toMatchObject({
          codigo: 'PRODUCTOS_NO_DISPONIBLES',
          productoIds: [productoId],
        });
      }
      expect(await prisma.codigoBarras.count({ where: { negocioId } })).toBe(0);
    });

    it('genera los de 500 productos juntos', async () => {
      await prisma.producto.createMany({
        data: Array.from({ length: 500 }, (_, i) => ({
          negocioId,
          sku: `MUCHOS-${i}`,
          nombre: `Producto ${i}`,
          unidadMedida: 'UNIDAD' as const,
          precioVenta: 10,
        })),
      });
      const productos = await prisma.producto.findMany({
        where: { negocioId },
        select: { id: true },
      });
      const res = await generar(productos.map((p) => p.id)).expect(200);
      const codigos = (res.body as Elegible[]).map((p) => p.codigo);
      expect(new Set(codigos).size).toBe(500);
    }, 30_000);
  });

  describe('el PDF', () => {
    it('reparte las etiquetas en hojas A4', async () => {
      const yerba = await crear('Yerba', { codigosBarras: [CODIGO] });
      const queso = await crear('Queso', {
        unidadMedida: 'KG',
        codigosBarras: ['QUESO-1'],
      });
      const A4 = [595, 842];
      expect(
        await paginasDe([
          [yerba.id, 20],
          [queso.id, 4],
        ]),
      ).toEqual([A4]);
      expect(
        await paginasDe([
          [yerba.id, 20],
          [queso.id, 5],
        ]),
      ).toEqual([A4, A4]);
      expect(await paginasDe([[yerba.id, 65]], 'A4_38X21')).toEqual([A4]);
      expect(await paginasDe([[yerba.id, 14]], 'A4_99X38')).toEqual([A4]);
    });

    it('en rollo va una por página, del tamaño de la etiqueta', async () => {
      const { id } = await crear('Yerba', { codigosBarras: [CODIGO] });
      expect(await paginasDe([[id, 3]], 'ROLLO_50X25')).toEqual(
        Array(3).fill([142, 71]),
      );
    });

    it('avisa cuáles no tienen código', async () => {
      const yerba = await crear('Yerba', { codigosBarras: [CODIGO] });
      const pan = await crear('Pan');
      const res = await imprimir([
        [yerba.id, 1],
        [pan.id, 1],
      ]).expect(409);
      expect(res.body).toMatchObject({
        codigo: 'PRODUCTOS_SIN_CODIGO',
        productoIds: [pan.id],
      });
      expect(res.body.message).toContain('"Pan"');
    });

    it('no imprime un código que no se podría leer', async () => {
      const { id } = await crear('Tornillo', {
        codigosBarras: ['TORNILLO-CABEZA-FRESADA'],
      });
      const res = await imprimir([[id, 1]], 'ROLLO_40X25').expect(409);
      expect(res.body).toMatchObject({
        codigo: 'CODIGO_NO_ENTRA',
        productoIds: [id],
      });
      await imprimir([[id, 1]], 'ROLLO_100X50').expect(200);
    });

    it('controla el tamaño y las cantidades', async () => {
      const yerba = await crear('Yerba', { codigosBarras: [CODIGO] });
      const pan = await crear('Pan', { codigosBarras: ['PAN'] });
      await imprimir([[yerba.id, 1]], 'A3').expect(400);
      await imprimir([]).expect(400);
      for (const cantidad of [0, 1.5, 2001]) {
        await imprimir([[yerba.id, cantidad]]).expect(400);
      }
      await imprimir([
        [yerba.id, 1],
        [yerba.id, 1],
      ]).expect(400);
      const res = await imprimir([
        [yerba.id, 1500],
        [pan.id, 501],
      ]).expect(400);
      expect(res.body.message).toContain('2.001');
    });
  });

  it('en el plan Básico no está incluido', async () => {
    const { id } = await crear('Yerba', { codigosBarras: [CODIGO] });
    await cambiarPlan('BASICO');
    const res = await imprimir([[id, 1]]).expect(403);
    expect(res.body.codigo).toBe('FUNCION_NO_INCLUIDA');
    await generar([id]).expect(403);
  });
});

describe('Barras de las etiquetas', () => {
  it.each([
    ['7791234567898', 'ean13'],
    ['036000291452', 'upca'],
    ['96385074', 'ean8'],
    ['04252614', 'upce'],
    ['INT-1', 'code128'],
    // De fábrica, con el verificador mal: se cargó antes de que se controlara.
    ['7791234567890', 'code128'],
  ])('%s va como %s', (codigo, simbologia) => {
    expect(simbologiaDe(codigo)).toBe(simbologia);
    expect(barrasDe(codigo).total).toBeGreaterThan(0);
  });

  it('dibuja las barras de un EAN-13', () => {
    const { anchos, total } = barrasDe(CODIGO);
    expect(total).toBe(95);
    // Tres barras de guarda, y las del primer número.
    expect(anchos.slice(0, 7)).toEqual([1, 1, 1, 1, 3, 1, 2]);
  });
});
