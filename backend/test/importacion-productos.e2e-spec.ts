import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { strToU8, zipSync } from 'fflate';
import { readSheet } from 'read-excel-file/universal-single-thread';
import request from 'supertest';
import { App } from 'supertest/types.js';
import writeExcelFile from 'write-excel-file/node';
import { AppModule } from './../src/app.module.js';
import type { ClaveRol, CodigoPermiso } from './../src/permisos/catalogo.js';
import { cargarPlanes } from './../src/planes/cargar-planes.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { borrarEmpresas } from './borrar-empresas.js';
import { borrarUsuarios } from './borrar-usuarios.js';
import { verificarCorreo } from './verificar-correo.js';

type Fila = {
  numero: number;
  accion: 'crear' | 'actualizar' | 'igual' | 'omitir' | 'rechazar';
  nombre: string | null;
  sku: string | null;
  cambios: { campo: string; antes: string | null; despues: string | null }[];
  errores: string[];
  advertencias: string[];
  stock: number | null;
};

type Resultado = {
  resumen: Record<
    | 'crear'
    | 'actualizar'
    | 'igual'
    | 'omitir'
    | 'rechazar'
    | 'conStock'
    | 'conAdvertencias',
    number
  >;
  sucursal: string | null;
  rechazadas: string | null;
};

type Revision = Resultado & {
  huella: string;
  avisos: string[];
  categoriasNuevas: string[];
  marcasNuevas: string[];
  filas: Fila[];
};

type Valor = string | number | null;
type Opciones = {
  existentes?: string;
  sucursalId?: string;
  huella?: string;
  token?: string;
  nombre?: string;
};

const TITULOS = ['Nombre', 'Unidad de medida', 'Precio de venta'];

describe('Importación de productos (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@importacion-e2e.test';
  const SUFIJO = ' importacion-e2e';
  const password = 'Segura123';

  let dueno: string;
  let negocioId: string;
  let central: string;

  const servidor = () => request(app.getHttpServer());

  const csv = (filas: Valor[][]) =>
    Buffer.from(
      filas
        .map((fila) =>
          fila
            .map((v) =>
              v === null ? '' : `"${String(v).replace(/"/g, '""')}"`,
            )
            .join(';'),
        )
        .join('\r\n'),
    );
  const xlsx = (filas: Valor[][]) => writeExcelFile(filas).toBuffer();
  const subir = (
    ruta: string,
    archivo: Buffer,
    {
      token = dueno,
      nombre = 'productos.xlsx',
      existentes = 'actualizar',
      ...campos
    }: Opciones = {},
  ) => {
    const pedido = servidor()
      .post(`/api/productos/importacion${ruta}`)
      .set('Authorization', `Bearer ${token}`)
      .field('existentes', existentes);
    for (const [campo, valor] of Object.entries(campos)) {
      if (valor) void pedido.field(campo, valor);
    }
    return pedido.attach('archivo', archivo, nombre);
  };
  const revisar = async (archivo: Buffer, opciones?: Opciones) =>
    (await subir('/revision', archivo, opciones).expect(200)).body as Revision;
  // Revisa y confirma, como en la pantalla.
  const importar = async (archivo: Buffer, opciones?: Opciones) => {
    const { huella } = await revisar(archivo, opciones);
    const res = await subir('', archivo, { ...opciones, huella }).expect(200);
    return res.body as Resultado;
  };
  const rechazo = async (archivo: Buffer, opciones?: Opciones) =>
    (await subir('/revision', archivo, opciones).expect(400)).body
      .message as string;
  const crear = async (nombre: string, datos: object = {}) =>
    (
      await servidor()
        .post('/api/productos')
        .set('Authorization', `Bearer ${dueno}`)
        .send({ nombre, unidadMedida: 'UNIDAD', precioVenta: 100, ...datos })
        .expect(201)
    ).body as { id: string; sku: string };
  const cargarStock = (productoId: string, cantidad: number) =>
    servidor()
      .post('/api/stock/carga-inicial')
      .set('Authorization', `Bearer ${dueno}`)
      .send({ sucursalId: central, productos: [{ productoId, cantidad }] })
      .expect(204);
  const productos = () =>
    prisma.producto.findMany({
      where: { negocioId },
      orderBy: { sku: 'asc' },
      include: {
        categoria: { include: { categoriaPadre: true } },
        marca: true,
        codigosBarras: { orderBy: { codigo: 'asc' } },
        stock: true,
        movimientos: true,
      },
    });
  const leerRechazadas = async ({ rechazadas }: Resultado) =>
    readSheet(Buffer.from(rechazadas!, 'base64'));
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

  describe('plantilla', () => {
    const bajar = async (token = dueno) => {
      const res = await servidor()
        .get('/api/productos/importacion/plantilla')
        .set('Authorization', `Bearer ${token}`)
        .buffer()
        .parse((respuesta, listo) => {
          const partes: Buffer[] = [];
          respuesta.on('data', (parte: Buffer) => partes.push(parte));
          respuesta.on('end', () => listo(null, Buffer.concat(partes)));
        })
        .expect(200);
      expect(res.headers['content-disposition']).toContain(
        'plantilla-productos.xlsx',
      );
      return res.body as Buffer;
    };

    it('trae los títulos y una hoja que explica cada columna', async () => {
      const plantilla = await bajar();
      const [titulos, ...resto] = await readSheet(plantilla);
      expect(titulos).toEqual([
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
        'Stock inicial',
      ]);
      expect(resto).toEqual([]);
      const ayuda = await readSheet(plantilla, 'Ayuda');
      expect(ayuda).toHaveLength(13);
      // Sin completar, se avisa.
      expect(await rechazo(plantilla)).toContain('no tiene productos');
    });

    it('el ejemplo de la ayuda se puede importar', async () => {
      const [, ...ayuda] = await readSheet(await bajar(), 'Ayuda');
      const archivo = csv([
        ayuda.map((fila) => fila[0] as unknown as string),
        ayuda.map((fila) => fila[3] as unknown as string),
      ]);
      const { filas } = await revisar(archivo, { sucursalId: central });
      expect(filas[0]).toMatchObject({
        accion: 'crear',
        errores: [],
        stock: 24,
      });
    });

    it('sin permiso, no trae el costo ni el stock', async () => {
      const token = await conRol('EMPLEADO', [
        'productos.ver',
        'productos.editar',
      ]);
      const [titulos] = await readSheet(await bajar(token));
      expect(titulos).not.toContain('Costo');
      expect(titulos).not.toContain('Stock inicial');
    });
  });

  it('crea los productos con todos sus datos y el stock como movimiento', async () => {
    const otra = (
      await servidor()
        .post('/api/sucursales')
        .set('Authorization', `Bearer ${dueno}`)
        .send({ nombre: 'Norte' })
        .expect(201)
    ).body.id as string;
    const archivo = await xlsx([
      [
        ...TITULOS,
        'SKU',
        'Códigos de barras',
        'Descripción',
        'Categoría',
        'Subcategoría',
        'Marca',
        'Costo',
        'IVA (%)',
        'Stock inicial',
      ],
      [
        'Yerba',
        'unidad',
        4350.5,
        'YER-1',
        '7791234567898, INT-1',
        'De 500 g',
        'Almacén',
        'Infusiones',
        'La Merced',
        2900,
        21,
        24,
      ],
      // El stock va en la unidad del producto; lo opcional puede faltar.
      [
        'Queso',
        'Kilo',
        9000,
        null,
        null,
        null,
        'almacen',
        null,
        'LA MERCED',
        null,
        null,
        1.5,
      ],
    ]);
    const revision = await revisar(archivo, { sucursalId: central });
    expect(revision).toMatchObject({
      resumen: { crear: 2, rechazar: 0, conStock: 2 },
      sucursal: expect.any(String),
      avisos: [],
      categoriasNuevas: expect.arrayContaining(['Almacén › Infusiones']),
      marcasNuevas: ['LA MERCED'],
      rechazadas: null,
    });
    // Revisar no guarda nada.
    expect(await productos()).toEqual([]);

    expect(await importar(archivo, { sucursalId: central })).toMatchObject({
      resumen: { crear: 2, conStock: 2 },
    });
    const [queso, yerba] = await productos();
    expect(yerba).toMatchObject({
      nombre: 'Yerba',
      sku: 'YER-1',
      descripcion: 'De 500 g',
      unidadMedida: 'UNIDAD',
      activo: true,
      categoria: {
        nombre: 'Infusiones',
        categoriaPadre: { nombre: 'Almacén' },
      },
      marca: { nombre: 'La Merced' },
      codigosBarras: [{ codigo: '7791234567898' }, { codigo: 'INT-1' }],
    });
    expect(Number(yerba.precioVenta)).toBe(4350.5);
    expect(Number(yerba.precioCosto)).toBe(2900);
    expect(Number(yerba.alicuotaIva)).toBe(21);
    expect(queso).toMatchObject({
      sku: 'P-00001',
      unidadMedida: 'KG',
      categoria: { nombre: 'Almacén', categoriaPadreId: null },
      marcaId: yerba.marcaId,
    });
    // Fila de stock en todas las sucursales; el movimiento, solo en la elegida.
    expect(yerba.stock).toHaveLength(2);
    expect(
      Number(yerba.stock.find((s) => s.sucursalId === central)!.cantidad),
    ).toBe(24);
    expect(
      Number(yerba.stock.find((s) => s.sucursalId === otra)!.cantidad),
    ).toBe(0);
    expect(yerba.movimientos).toMatchObject([
      { tipo: 'CARGA_INICIAL', sucursalId: central, autor: 'dueno' },
    ]);
    expect(Number(queso.movimientos[0].stockResultante)).toBe(1.5);

    const registro = await prisma.auditoria.findMany({
      where: { negocioId, accion: { startsWith: 'producto.' } },
    });
    expect(registro).toMatchObject([
      {
        accion: 'producto.importar',
        entidad: '2 productos',
        cambios: expect.arrayContaining([
          { campo: 'productosCreados', antes: null, despues: 2 },
          { campo: 'archivo', antes: null, despues: 'productos.xlsx' },
        ]),
      },
    ]);
  });

  it('muestra los errores de cada fila e importa las demás', async () => {
    await crear('Ajeno', { codigosBarras: ['EN-USO'], sku: 'AJ' });
    const archivo = csv([
      [...TITULOS, 'SKU', 'Código de barras', 'IVA', 'Subcategoría', 'Stock'],
      ['Buena', 'unidad', '1.234,50', 'B-1', null, '21%', null, '3'],
      [null, null, null, null, null, null, null, '1'],
      ['Sin unidad', 'docena', '100', null, null, null, null, null],
      ['Precio', 'kg', 'mil', null, null, null, null, null],
      ['Negativo', 'kg', '-5', null, null, null, null, null],
      ['Repetida', 'unidad', '10', 'b-1', null, null, null, null],
      ['Código malo', 'unidad', '10', null, '7791234567890', null, null, null],
      ['Exponente', 'unidad', '10', null, '7,79E+12', null, null, null],
      ['IVA', 'unidad', '10', null, null, '19', null, null],
      ['Medio', 'unidad', '10', null, null, null, null, '1,5'],
      ['Suelta', 'unidad', '10', null, null, null, 'Tés', null],
    ]);
    const { filas, resumen } = await revisar(archivo, { sucursalId: central });
    const errores = Object.fromEntries(
      filas.map((fila) => [fila.numero, fila.errores.join(' | ')]),
    );
    expect(errores[2]).toBe('');
    expect(errores[3]).toBe(
      'Falta completar "Nombre" | Falta completar "Unidad de medida" | Falta completar "Precio de venta"',
    );
    expect(errores[4]).toMatch(/^La unidad de medida "docena" no existe[^|]*$/);
    expect(errores[5]).toMatch(/^El precio de venta tiene que ser un número/);
    expect(errores[6]).toMatch(/^El precio de venta tiene que ser un número/);
    expect(errores[7]).toBe('El SKU b-1 ya está en la fila 2');
    expect(errores[8]).toContain('no es válido');
    expect(errores[9]).toContain('Excel recortó el código de barras');
    expect(errores[10]).toContain('El IVA "19" no es válido');
    expect(errores[11]).toContain('tiene que ser entera');
    expect(errores[12]).toContain('Indicá también la categoría');
    expect(resumen).toMatchObject({ crear: 1, rechazar: 10 });

    const resultado = await importar(archivo, { sucursalId: central });
    expect(resultado.resumen).toMatchObject({ crear: 1, rechazar: 10 });
    expect((await productos()).map((p) => p.nombre)).toEqual([
      'Ajeno',
      'Buena',
    ]);
    // Las rechazadas vuelven como vinieron, con el motivo.
    const [titulos, primera] = await leerRechazadas(resultado);
    expect(titulos.slice(0, 5)).toEqual([
      'Motivo del rechazo',
      'Fila original',
      ...TITULOS,
    ]);
    expect(primera[1]).toBe(3);
    expect(primera[0]).toContain('Falta completar "Nombre"');
  });

  it('el archivo de rechazadas, corregido, se puede volver a subir', async () => {
    const { rechazadas } = await revisar(
      csv([
        [...TITULOS, 'SKU'],
        ['Té', null, 100, '0012'],
      ]),
    );
    const corregido = await leerRechazadas({ rechazadas } as Resultado);
    corregido[1][3] = 'unidad' as never;
    const { filas, avisos } = await revisar(
      await xlsx(corregido as unknown as Valor[][]),
    );
    expect(avisos).toEqual([]);
    expect(filas).toMatchObject([{ accion: 'crear', sku: '0012' }]);
  });

  describe('con productos que ya existen', () => {
    it('los omite', async () => {
      await crear('Yerba', { sku: 'YER' });
      await crear('Azúcar', { codigosBarras: ['AZ-1'] });
      const archivo = csv([
        [...TITULOS, 'SKU', 'Códigos de barras'],
        ['Otra yerba', 'unidad', 999, 'yer', null],
        // Aunque le falten datos: no se la toca.
        ['Otra azúcar', null, 999, null, 'AZ-1'],
        ['Fideos', 'unidad', 50, null, null],
      ]);
      const resultado = await importar(archivo, { existentes: 'omitir' });
      expect(resultado.resumen).toMatchObject({ crear: 1, omitir: 2 });
      expect((await productos()).map((p) => p.nombre).sort()).toEqual([
        'Azúcar',
        'Fideos',
        'Yerba',
      ]);
    });

    it('los actualiza, sin tocar lo que está vacío', async () => {
      const { id } = await crear('Yerba', {
        sku: 'YER',
        descripcion: 'Suave',
        codigosBarras: ['Y-1'],
        marca: 'Merced',
        precioCosto: 50,
      });
      await crear('Azúcar', { codigosBarras: ['AZ-1'] });
      const archivo = csv([
        // Sin las columnas obligatorias: solo hacen falta para crear.
        ['SKU', 'Códigos de barras', 'Precio', 'Costo', 'Marca', 'Descripción'],
        ['YER', 'Y-2', '120', '60', 'MERCED', null],
        ['AZ', 'AZ-1', '100', null, null, null],
      ]);
      const { filas } = await revisar(archivo);
      expect(filas[0]).toMatchObject({
        accion: 'actualizar',
        nombre: 'Yerba',
        cambios: [
          { campo: 'Códigos de barras', antes: 'Y-1', despues: 'Y-1, Y-2' },
          { campo: 'Precio de venta', antes: '100,00', despues: '120,00' },
          { campo: 'Costo', antes: '50,00', despues: '60,00' },
        ],
      });
      expect(filas[1].cambios).toEqual([
        { campo: 'SKU', antes: 'P-00001', despues: 'AZ' },
      ]);
      await importar(archivo);
      const [azucar, yerba] = await productos();
      expect(azucar).toMatchObject({ nombre: 'Azúcar', sku: 'AZ' });
      expect(yerba).toMatchObject({
        id,
        descripcion: 'Suave',
        marca: { nombre: 'Merced' },
        codigosBarras: [{ codigo: 'Y-1' }, { codigo: 'Y-2' }],
      });
      expect(Number(yerba.precioVenta)).toBe(120);
      expect(Number(yerba.precioCosto)).toBe(60);
      const [edicion] = await prisma.auditoria.findMany({
        where: { negocioId, accion: 'producto.editar', entidadId: id },
      });
      // El costo no queda en el registro.
      expect(edicion.cambios).toEqual([
        { campo: 'codigoBarras', antes: ['Y-1'], despues: ['Y-1', 'Y-2'] },
        { campo: 'precioVenta', antes: 100, despues: 120 },
      ]);
      // De nuevo ya no hay nada para cambiar.
      const otraVez = await revisar(archivo);
      expect(otraVez.resumen).toMatchObject({ actualizar: 0, igual: 2 });
      const res = await subir('', archivo, { huella: otraVez.huella });
      expect(res.status).toBe(400);
      expect(res.body.message).toBe('No hay ninguna fila para importar');
    });

    it('con movimientos no carga el stock ni cambia la unidad', async () => {
      const { id } = await crear('Yerba', { sku: 'YER' });
      await cargarStock(id, 5);
      const conStock = csv([
        ['SKU', 'Precio', 'Stock inicial'],
        ['YER', 200, 80],
      ]);
      const { filas } = await revisar(conStock, { sucursalId: central });
      expect(filas[0]).toMatchObject({ accion: 'actualizar', stock: null });
      expect(filas[0].advertencias[0]).toContain('ya tiene movimientos');
      await importar(conStock, { sucursalId: central });
      const [yerba] = await productos();
      expect(Number(yerba.precioVenta)).toBe(200);
      expect(Number(yerba.stock[0].cantidad)).toBe(5);

      const conUnidad = csv([
        ['SKU', 'Unidad'],
        ['YER', 'kg'],
      ]);
      expect((await revisar(conUnidad)).filas[0].errores[0]).toContain(
        'la unidad de medida no se puede cambiar',
      );
    });

    it('sin movimientos, carga solo el stock', async () => {
      const { id } = await crear('Yerba', { sku: 'YER' });
      const antes = await prisma.producto.findUniqueOrThrow({ where: { id } });
      const archivo = csv([
        ['SKU', 'Stock inicial'],
        ['YER', 80],
      ]);
      expect(await importar(archivo, { sucursalId: central })).toMatchObject({
        resumen: { actualizar: 1, conStock: 1 },
      });
      const [yerba] = await productos();
      expect(Number(yerba.stock[0].cantidad)).toBe(80);
      expect(yerba.actualizadoEn).toEqual(antes.actualizadoEn);
    });

    it('rechaza los códigos de otro producto y los que tienen variantes', async () => {
      await crear('Yerba', { sku: 'YER' });
      await crear('Azúcar', { sku: 'AZ', codigosBarras: ['AZ-1'] });
      await crear('Remera', {
        sku: 'REM',
        variantes: {
          atributos: ['Talle'],
          combinaciones: [{ valores: ['M'], sku: 'REM-M' }],
        },
      });
      const { filas } = await revisar(
        csv([
          ['SKU', 'Códigos de barras', 'Precio'],
          ['YER', 'AZ-1', 10],
          ['REM', null, 10],
          ['REM-M', null, 10],
        ]),
      );
      expect(filas.map((f) => f.errores[0])).toEqual([
        'El código de barras AZ-1 ya lo usa "Azúcar" (SKU AZ)',
        '"Remera" tiene variantes: se edita desde Productos',
        '"Remera (M)" es una variante: se edita desde Productos',
      ]);
    });

    it('si cambiaron desde la revisión, no importa nada', async () => {
      const { id } = await crear('Yerba', { sku: 'YER' });
      const archivo = csv([
        [...TITULOS, 'SKU'],
        ['Yerba', 'unidad', 200, 'YER'],
        ['Té', 'unidad', 50, null],
      ]);
      const { huella } = await revisar(archivo);
      await prisma.producto.update({
        where: { id },
        data: { precioVenta: 150 },
      });
      const res = await subir('', archivo, { huella }).expect(409);
      expect(res.body.codigo).toBe('IMPORTACION_CAMBIO');
      expect(await productos()).toHaveLength(1);
      // Lo que se eligió también cuenta.
      const nueva = await revisar(archivo);
      await subir('', archivo, {
        huella: nueva.huella,
        existentes: 'omitir',
      }).expect(409);
    });
  });

  it('advierte lo que conviene mirar antes de confirmar', async () => {
    await crear('Yerba');
    const { filas, resumen } = await revisar(
      csv([
        [...TITULOS, 'Costo'],
        ['yerba', 'unidad', 100, null],
        ['Té', 'unidad', 100, 150],
        ['Té', 'unidad', 100, null],
      ]),
    );
    expect(filas.map((f) => f.accion)).toEqual(['crear', 'crear', 'crear']);
    expect(filas.map((f) => f.advertencias[0])).toEqual([
      expect.stringContaining('Ya hay un producto con este nombre'),
      'El precio de venta queda por debajo del costo',
      'Tiene el mismo nombre que la fila 3',
    ]);
    expect(resumen.conAdvertencias).toBe(3);
  });

  it('los SKU generados no pisan los del archivo', async () => {
    await importar(
      csv([
        [...TITULOS, 'SKU'],
        ['A', 'unidad', 1, null],
        ['B', 'unidad', 1, 'P-00001'],
        ['C', 'unidad', 1, null],
      ]),
    );
    expect((await productos()).map((p) => [p.sku, p.nombre])).toEqual([
      ['P-00001', 'B'],
      ['P-00002', 'A'],
      ['P-00003', 'C'],
    ]);
  });

  it('avisa del stock sin sucursal y de las columnas que no reconoce', async () => {
    const { avisos, filas } = await revisar(
      csv([
        [...TITULOS, 'Stock inicial', 'Proveedor'],
        // Lo que no se importa tampoco puede estar mal.
        ['Té', 'unidad', 100, 'muchos', 'Pérez'],
      ]),
    );
    expect(filas[0]).toMatchObject({ accion: 'crear', stock: null });
    expect(avisos).toEqual([
      'No reconocemos la columna "Proveedor": no se importa.',
      expect.stringContaining('elegí en qué sucursal'),
    ]);
  });

  describe('permisos', () => {
    it('hace falta poder editar productos', async () => {
      const token = await conRol('EMPLEADO');
      await subir('/revision', csv([TITULOS]), { token }).expect(403);
    });

    it('sin los demás, no toca costos, precios, categorías ni stock', async () => {
      await crear('Yerba', { sku: 'YER', precioCosto: 90 });
      const token = await conRol('EMPLEADO', [
        'productos.ver',
        'productos.editar',
      ]);
      const archivo = csv([
        [...TITULOS, 'SKU', 'Costo', 'Categoría', 'Stock inicial'],
        ['Yerba', null, 80, 'YER', 10, null, null],
        ['Té', 'unidad', 80, null, 200, null, 5],
        ['Café', 'unidad', 80, null, null, 'Nueva', null],
      ]);
      const { filas, avisos } = await revisar(archivo, { token });
      expect(avisos).toEqual([
        'No tenés permiso para cargar la columna "Costo": no se importa.',
        'No tenés permiso para cargar la columna "Stock inicial": no se importa.',
      ]);
      expect(filas[0].errores).toEqual([
        'No tenés permiso para cambiar el precio de un producto',
      ]);
      expect(filas[1]).toMatchObject({ accion: 'crear', advertencias: [] });
      expect(filas[2].errores[0]).toContain('no tenés permiso para crearla');
      await subir('/revision', archivo, { token, sucursalId: central }).expect(
        403,
      );
    });

    it('cada empresa ve solo lo suyo', async () => {
      await crear('Yerba', { sku: 'YER', codigosBarras: ['Y-1'] });
      const ajeno = await registrar('ajeno');
      await crearEmpresa(ajeno, 'Otra');
      const archivo = csv([
        [...TITULOS, 'SKU', 'Códigos de barras'],
        ['Mía', 'unidad', 10, 'YER', 'Y-1'],
      ]);
      const { filas } = await revisar(archivo, { token: ajeno });
      expect(filas[0].accion).toBe('crear');
      await importar(archivo, { token: ajeno });
      expect((await productos())[0].nombre).toBe('Yerba');
      await subir('/revision', archivo, {
        token: ajeno,
        sucursalId: central,
      }).expect(403);
    });
  });

  describe('archivos', () => {
    const FILA = 'Ñoquis;unidad;1.500,50';

    it('lee .csv de Excel en Windows-1252, con coma y con tabulaciones', async () => {
      const titulos = TITULOS.join(';');
      const variantes = [
        Buffer.from(`${titulos}\r\n${FILA}`, 'latin1'),
        Buffer.from(`\ufeff${titulos}\n${FILA}\n`),
        Buffer.from(
          `\ufeff${titulos}\n${FILA}`.replaceAll(';', '\t'),
          'utf16le',
        ),
        Buffer.from(`${TITULOS.join(',')}\nÑoquis,unidad,"1.500,50"`),
      ];
      for (const archivo of variantes) {
        const { filas } = await revisar(archivo, { nombre: 'a.csv' });
        expect(filas).toMatchObject([
          { numero: 2, nombre: 'Ñoquis', accion: 'crear', errores: [] },
        ]);
      }
    });

    it('conserva el número de fila aunque haya filas vacías', async () => {
      const archivo = await xlsx([
        [null, null, null],
        TITULOS,
        [null, null, null],
        ['Té', 'unidad', 10],
      ]);
      expect((await revisar(archivo)).filas).toMatchObject([{ numero: 4 }]);
    });

    it('acepta códigos numéricos y el IVA como porcentaje', async () => {
      const archivo = await xlsx([
        [...TITULOS, 'Código de barras', 'IVA (%)'],
        ['Té', 'unidad', 10.333333, 7791234567898, 0.105],
      ]);
      await importar(archivo);
      const [te] = await productos();
      expect(te.codigosBarras).toMatchObject([{ codigo: '7791234567898' }]);
      expect(Number(te.alicuotaIva)).toBe(10.5);
      expect(Number(te.precioVenta)).toBe(10.33);
    });

    it('rechaza lo que no se puede leer', async () => {
      expect(
        await rechazo(
          csv([
            ['Hola', 'Chau'],
            ['1', '2'],
          ]),
        ),
      ).toContain('No encontramos los títulos');
      expect(
        await rechazo(
          csv([
            ['Nombre', 'nombre'],
            ['1', '2'],
          ]),
        ),
      ).toContain('más de una vez');
      expect(await rechazo(Buffer.from('\n\n'))).toBe('El archivo está vacío');
      expect(
        await rechazo(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 1, 2])),
      ).toContain('.xls');
      expect(await rechazo(Buffer.from('PK\x03\x04roto'))).toContain(
        'No pudimos leer',
      );
      expect(
        await rechazo(Buffer.from(zipSync({ 'a.txt': strToU8('hola') }))),
      ).toContain('No pudimos leer');
      expect(await rechazo(Buffer.from([1, 0, 2]))).toContain('.xlsx o .csv');
      // Pesa poco, pero descomprimido es enorme.
      const bomba = zipSync({ 'a.xml': new Uint8Array(61 * 1024 * 1024) });
      expect(await rechazo(Buffer.from(bomba))).toContain(
        'demasiado contenido',
      );
      const res = await servidor()
        .post('/api/productos/importacion/revision')
        .set('Authorization', `Bearer ${dueno}`)
        .field('existentes', 'omitir')
        .expect(400);
      expect(res.body.message).toContain('Elegí un archivo');
    });

    it('tiene un máximo de filas y de tamaño', async () => {
      const filas = Array.from({ length: 5001 }, () => ['Té', 'unidad', 1]);
      expect(await rechazo(csv([TITULOS, ...filas]))).toContain(
        'el máximo es 5.000',
      );
      const res = await subir(
        '/revision',
        Buffer.alloc(5 * 1024 * 1024 + 1, 'a'),
      ).expect(413);
      expect(res.body.message).toBe('El archivo no puede pesar más de 5 MB');
    });
  });
});
