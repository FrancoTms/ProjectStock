import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { readSheet } from 'read-excel-file/universal-single-thread';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import type { ClaveRol, CodigoPermiso } from './../src/permisos/catalogo.js';
import { cargarPlanes } from './../src/planes/cargar-planes.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { borrarEmpresas } from './borrar-empresas.js';
import { borrarUsuarios } from './borrar-usuarios.js';
import { verificarCorreo } from './verificar-correo.js';

type Filtros = Record<string, string>;
type Revision = {
  resumen: Record<'crear' | 'actualizar' | 'igual' | 'rechazar', number>;
  avisos: string[];
  filas: { nombre: string; accion: string; errores: string[] }[];
};

const PLANTILLA = [
  'Nombre',
  'Unidad de medida',
  'Precio de venta',
  'SKU',
  'Códigos de barras',
  'Descripción',
  'Categoría',
  'Subcategoría',
  'Marca',
  'Costo',
  'IVA (%)',
];

describe('Exportación de productos y stock (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@exportacion-e2e.test';
  const SUFIJO = ' exportacion-e2e';
  const password = 'Segura123';

  let dueno: string;
  let negocioId: string;
  let central: string;

  const servidor = () => request(app.getHttpServer());
  const pedir = (filtros: Filtros = {}, token = dueno) =>
    servidor()
      .get('/api/productos/exportacion')
      .query(filtros)
      .set('Authorization', `Bearer ${token}`)
      .buffer()
      .parse((r, listo) => {
        const partes: Buffer[] = [];
        r.on('data', (parte: Buffer) => partes.push(parte));
        r.on('end', () => listo(null, Buffer.concat(partes)));
      });
  const archivo = async (filtros?: Filtros, token?: string) =>
    (await pedir(filtros, token).expect(200)).body as Buffer;
  // Cada fila, por el título de la columna.
  const exportar = async (filtros?: Filtros, token?: string) => {
    const [titulos, ...filas] = await readSheet(await archivo(filtros, token));
    return {
      titulos: titulos as unknown as string[],
      filas: filas.map((fila) =>
        Object.fromEntries(titulos.map((t, i) => [String(t), fila[i]])),
      ),
    };
  };
  const nombres = async (filtros?: Filtros, token?: string) =>
    (await exportar(filtros, token)).filas.map((f) => f.Nombre);
  const revisar = async (contenido: Buffer, nombre: string) =>
    (
      await servidor()
        .post('/api/productos/importacion/revision')
        .set('Authorization', `Bearer ${dueno}`)
        .field('existentes', 'actualizar')
        .field('sucursalId', central)
        .attach('archivo', contenido, nombre)
        .expect(200)
    ).body as Revision;
  const crear = async (nombre: string, datos: object = {}) =>
    (
      await servidor()
        .post('/api/productos')
        .set('Authorization', `Bearer ${dueno}`)
        .send({ nombre, unidadMedida: 'UNIDAD', precioVenta: 100, ...datos })
        .expect(201)
    ).body as {
      id: string;
      sku: string;
      variantes: { id: string; variante: string }[];
    };
  const crearCategoria = async (nombre: string, categoriaPadreId?: string) =>
    (
      await servidor()
        .post('/api/categorias')
        .set('Authorization', `Bearer ${dueno}`)
        .send({ nombre, categoriaPadreId })
        .expect(201)
    ).body.id as string;
  const crearSucursal = async (nombre: string) =>
    (
      await servidor()
        .post('/api/sucursales')
        .set('Authorization', `Bearer ${dueno}`)
        .send({ nombre })
        .expect(201)
    ).body.id as string;
  const cargarStock = (
    productoId: string,
    cantidad: number,
    sucursalId = central,
  ) =>
    servidor()
      .post('/api/stock/carga-inicial')
      .set('Authorization', `Bearer ${dueno}`)
      .send({ sucursalId, productos: [{ productoId, cantidad }] })
      .expect(204);
  const crearYerba = async () => {
    const almacen = await crearCategoria('Almacén');
    return crear('Yerba mate; "suave"', {
      precioVenta: 4350.5,
      precioCosto: 2900,
      alicuotaIva: 10.5,
      sku: '00012',
      codigosBarras: ['7791234567898', 'INT-1'],
      descripcion: 'Paquete\nde 500 g',
      categoriaId: await crearCategoria('Infusiones', almacen),
      marca: 'La Merced',
    });
  };
  const crearRemera = () =>
    crear('Remera', {
      descripcion: 'De algodón',
      marca: 'Norte',
      precioCosto: 50,
      sku: 'REM',
      variantes: {
        atributos: ['Talle'],
        combinaciones: [
          { valores: ['M'] },
          { valores: ['L'], precioVenta: 120 },
        ],
      },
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
  // Con los permisos de ese rol de sistema, o solo con los que se piden.
  const conRol = async (clave: ClaveRol, soloCon?: CodigoPermiso[]) => {
    const token = await registrar(clave.toLowerCase());
    const rol = await prisma.rol.findFirstOrThrow({
      where: { negocioId, clave },
    });
    if (soloCon) {
      await prisma.rolPermiso.deleteMany({ where: { rolId: rol.id } });
      const permisos = await prisma.permiso.findMany({
        where: { codigo: { in: soloCon } },
      });
      await prisma.rolPermiso.createMany({
        data: permisos.map((p) => ({
          rolId: rol.id,
          permisoId: p.id,
          negocioId,
        })),
      });
    }
    const { id: usuarioId } = await prisma.usuario.update({
      where: { email: `${clave.toLowerCase()}${DOMINIO}` },
      data: { negocioId, rolId: rol.id },
    });
    await prisma.usuarioSucursal.create({
      data: { usuarioId, sucursalId: central, negocioId },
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
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  it('lleva las columnas de la plantilla de importación, con el stock', async () => {
    const { id } = await crearYerba();
    await cargarStock(id, 24);

    const { titulos, filas } = await exportar();

    expect(titulos).toEqual([...PLANTILLA, 'Stock actual']);
    expect(filas).toEqual([
      {
        Nombre: 'Yerba mate; "suave"',
        'Unidad de medida': 'unidad',
        'Precio de venta': 4350.5,
        SKU: '00012',
        'Códigos de barras': '7791234567898, INT-1',
        Descripción: 'Paquete\nde 500 g',
        Categoría: 'Almacén',
        Subcategoría: 'Infusiones',
        Marca: 'La Merced',
        Costo: 2900,
        'IVA (%)': 10.5,
        'Stock actual': 24,
      },
    ]);
  });

  it('en CSV lleva lo mismo, como lo guarda Excel en español', async () => {
    const { id } = await crear('=1+1', {
      unidadMedida: 'KG',
      precioVenta: 99.9,
      sku: '-A',
    });
    await cargarStock(id, 1.125);

    const res = await pedir({ formato: 'csv' }).expect(200);

    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['content-disposition']).toContain('productos.csv');
    expect((res.body as Buffer).toString()).toBe(
      [
        `\uFEFF${PLANTILLA.join(';')};Stock actual`,
        '"\t=1+1";kg;99,9;"\t-A";;;;;;;;1,125',
        '',
      ].join('\r\n'),
    );
  });

  it.each(['xlsx', 'csv'])(
    'al importar el mismo .%s no cambia nada ni carga el stock',
    async (formato) => {
      const yerba = await crearYerba();
      await cargarStock(yerba.id, 24);
      await crear('=1+1', { sku: '@raro', unidadMedida: 'LITRO' });
      await crear('Cable', {
        unidadMedida: 'METRO',
        precioVenta: 2000,
        precioCosto: 1234.56,
      });

      const { resumen, avisos } = await revisar(
        await archivo({ formato }),
        `productos.${formato}`,
      );

      expect(resumen).toMatchObject({
        igual: 3,
        crear: 0,
        actualizar: 0,
        rechazar: 0,
        conStock: 0,
        conAdvertencias: 0,
      });
      expect(avisos).toEqual([
        expect.stringMatching(/no se importan: Stock actual\./),
      ]);
    },
  );

  it('separa el stock por sucursal, aunque haya una elegida arriba', async () => {
    const norte = await crearSucursal('Norte');
    const { id } = await crear('Yerba');
    await cargarStock(id, 5);
    await cargarStock(id, 7, norte);
    await prisma.usuario.update({
      where: { email: `dueno${DOMINIO}` },
      data: { sucursalActivaId: norte },
    });
    const { nombre } = await prisma.sucursal.findUniqueOrThrow({
      where: { id: central },
    });

    const { titulos, filas } = await exportar();

    expect(titulos.slice(PLANTILLA.length)).toEqual([
      `Stock en ${nombre}`,
      'Stock en Norte',
    ]);
    expect(filas[0]).toMatchObject({
      [`Stock en ${nombre}`]: 5,
      'Stock en Norte': 7,
    });
    const { avisos } = await revisar(await archivo(), 'productos.xlsx');
    expect(avisos).toEqual([
      expect.stringContaining(`Stock en ${nombre}, Stock en Norte`),
    ]);
  });

  it('de las otras sucursales no muestra nada a quien no trabaja en ellas', async () => {
    const norte = await crearSucursal('Norte');
    const { id } = await crear('Yerba');
    await cargarStock(id, 5);
    await cargarStock(id, 7, norte);
    const encargado = await conRol('ENCARGADO');

    const { titulos, filas } = await exportar({}, encargado);

    expect(titulos.filter((t) => t.startsWith('Stock'))).toEqual([
      'Stock actual',
    ]);
    expect(filas[0]['Stock actual']).toBe(5);
  });

  it('exporta los mismos que el listado, en el mismo orden y sin páginas', async () => {
    for (let i = 1; i <= 25; i++) {
      await crear(`Yerba ${String(i).padStart(2, '0')}`, { precioVenta: i });
    }
    await crear('Azúcar', { precioVenta: 50 });
    const filtros = { buscar: 'yerba', orden: 'precio', direccion: 'desc' };

    const exportados = await nombres({ ...filtros, pagina: '2' });

    const listados: string[] = [];
    for (const pagina of ['1', '2']) {
      const res = await servidor()
        .get('/api/productos')
        .query({ ...filtros, pagina })
        .set('Authorization', `Bearer ${dueno}`)
        .expect(200);
      listados.push(...res.body.productos.map((p: Filtros) => p.nombre));
    }
    expect(exportados).toHaveLength(25);
    expect(exportados).toEqual(listados);
  });

  it('respeta la categoría, la marca, el stock y el estado', async () => {
    const yerba = await crearYerba();
    await cargarStock(yerba.id, 3);
    await crear('Azúcar', { marca: 'Otra' });
    const viejo = await crear('Viejo');
    await servidor()
      .patch(`/api/productos/${viejo.id}/estado`)
      .set('Authorization', `Bearer ${dueno}`)
      .send({ activo: false })
      .expect(200);
    const { categoria, marca } = await prisma.producto.findUniqueOrThrow({
      where: { id: yerba.id },
      include: { categoria: true, marca: true },
    });
    const suNombre = ['Yerba mate; "suave"'];

    // La principal incluye sus subcategorías.
    expect(await nombres({ categoria: categoria!.categoriaPadreId! })).toEqual(
      suNombre,
    );
    expect(await nombres({ marca: marca!.id })).toEqual(suNombre);
    expect(await nombres({ stock: 'con' })).toEqual(suNombre);
    expect(await nombres()).toEqual(['Azúcar', ...suNombre]);
    const { filas } = await exportar({ estado: 'todos' });
    expect(filas.map((f) => [f.Nombre, f.Estado])).toEqual([
      ['Azúcar', 'Activo'],
      ['Viejo', 'Inactivo'],
      [suNombre[0], 'Activo'],
    ]);
    // Sin resultados quedan los títulos.
    const vacio = await exportar({ buscar: 'nada' });
    expect(vacio.titulos).toEqual([...PLANTILLA, 'Stock actual']);
    expect(vacio.filas).toEqual([]);
  });

  it('de un producto con variantes va una fila por cada una', async () => {
    const { variantes } = await crearRemera();
    await cargarStock(variantes[1].id, 4);

    const { filas } = await exportar();

    expect(filas).toEqual([
      expect.objectContaining({
        Nombre: 'Remera (M)',
        'Precio de venta': 100,
        SKU: 'REM-M',
        Descripción: 'De algodón',
        Marca: 'Norte',
        Costo: 50,
        'Stock actual': 0,
      }),
      expect.objectContaining({
        Nombre: 'Remera (L)',
        'Precio de venta': 120,
        SKU: 'REM-L',
        'Stock actual': 4,
      }),
    ]);
    // La importación no las cambia, y dice por qué.
    const { resumen, filas: revisadas } = await revisar(
      await archivo(),
      'productos.xlsx',
    );
    expect(resumen).toMatchObject({ rechazar: 2, crear: 0 });
    expect(revisadas[0].errores).toEqual([
      '"Remera (M)" es una variante: se edita desde Productos',
    ]);
  });

  it('sin permiso no lleva los costos ni el stock', async () => {
    const { id } = await crearYerba();
    await cargarStock(id, 24);
    const empleado = await conRol('EMPLEADO', ['productos.ver']);

    const { titulos } = await exportar({}, empleado);

    expect(titulos).toEqual(PLANTILLA.filter((t) => t !== 'Costo'));
    const texto = (await archivo({ formato: 'csv' }, empleado)).toString();
    expect(texto).not.toContain('2900');
    // Filtrar por stock también lo muestra.
    await pedir({ stock: 'con' }, empleado).expect(403);
  });

  it('no incluye los productos de otra empresa', async () => {
    await crear('Yerba');
    const otro = await registrar('otro');
    await crearEmpresa(otro, 'Otra');

    expect(await nombres({}, otro)).toEqual([]);
  });

  it('rechaza un formato que no existe', async () => {
    await pedir({ formato: 'pdf' }).expect(400);
  });
});
