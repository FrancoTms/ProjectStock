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

type Fila = {
  id: string;
  nombre: string;
  variante: string | null;
  contado: string | null;
  ubicacion: string | null;
  stock?: string | null;
  contadores: string[];
  agregado: boolean;
  recontar: boolean;
  hay?: string;
  ajustado?: boolean;
  costo?: string | null;
};

describe('Recuentos de inventario (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@recuentos-e2e.test';
  const SUFIJO = ' recuentos-e2e';
  const password = 'Segura123';
  const RUTA = '/stock/recuentos';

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
    put: (url: string, datos: object) =>
      servidor()
        .put(`/api${url}`)
        .set('Authorization', `Bearer ${token}`)
        .send(datos),
  });
  // Con lo que hay en el Centro según el sistema.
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
  const iniciar = (datos: object = {}, token = dueno) =>
    como(token).post(RUTA, { sucursalId: central, alcance: 'TOTAL', ...datos });
  const iniciado = async (datos: object = {}, token = dueno) =>
    (await iniciar(datos, token).expect(201)).body.id as string;
  const escanear = (id: string, codigo: string, token = dueno) =>
    como(token).post(`${RUTA}/${id}/escaneos`, { codigo });
  const contar = (
    id: string,
    productoId: string,
    cantidad: number | null,
    anterior: number | null = null,
    token = dueno,
  ) =>
    como(token).put(`${RUTA}/${id}/productos/${productoId}`, {
      cantidad,
      anterior,
    });
  const finalizar = (id: string, datos: object = {}, token = dueno) =>
    como(token).post(`${RUTA}/${id}/finalizacion`, datos);
  const cancelar = (id: string, token = dueno) =>
    como(token).post(`${RUTA}/${id}/cancelacion`);
  // Con lo que se ve en ese momento, como la pantalla.
  const finalizadoEn = async (id: string) =>
    (
      await prisma.recuento.findUniqueOrThrow({ where: { id } })
    ).cerradoEn?.toISOString() ?? new Date().toISOString();
  const aprobar = async (id: string, datos: object = {}, token = dueno) =>
    como(token).post(`${RUTA}/${id}/aprobacion`, {
      finalizadoEn: await finalizadoEn(id),
      ...datos,
    });
  const recontar = async (id: string, productoIds: string[], token = dueno) =>
    como(token).post(`${RUTA}/${id}/reconteo`, {
      finalizadoEn: await finalizadoEn(id),
      productoIds,
    });
  const descartar = (id: string, token = dueno) =>
    como(token).post(`${RUTA}/${id}/descarte`);
  const ajustar = (
    productoId: string,
    operacion: string,
    cantidad: number,
    stockActual: number,
    motivo = 'DEVOLUCION',
  ) =>
    como(dueno)
      .post('/stock/ajustes', {
        sucursalId: central,
        productoId,
        operacion,
        motivo,
        cantidad,
        stockActual,
      })
      .expect(200);
  const ver = async (id: string, token = dueno) =>
    (await como(token).get(`${RUTA}/${id}`).expect(200)).body as Record<
      string,
      unknown
    >;
  const lista = async (id: string, filtros = '', token = dueno) =>
    (await como(token).get(`${RUTA}/${id}/productos?${filtros}`).expect(200))
      .body as { total: number; productos: Fila[] };
  const nombres = async (id: string, filtros = '') =>
    (await lista(id, filtros)).productos.map((p) =>
      p.variante ? `${p.nombre} (${p.variante})` : p.nombre,
    );
  const crearCategoria = async (nombre: string, categoriaPadreId?: string) =>
    (
      await como(dueno)
        .post('/categorias', { nombre, categoriaPadreId })
        .expect(201)
    ).body.id as string;
  const cambiarPlan = (codigo: string) =>
    prisma.suscripcion.update({
      where: { negocioId },
      data: { plan: { connect: { codigo } } },
    });
  const darPermisos = async (clave: ClaveRol, codigos: string[]) => {
    const rol = await prisma.rol.findFirstOrThrow({
      where: { negocioId, clave },
    });
    const permisos = await prisma.permiso.findMany({
      where: { codigo: { in: codigos } },
    });
    await prisma.rolPermiso.deleteMany({ where: { rolId: rol.id } });
    await prisma.rolPermiso.createMany({
      data: permisos.map((p) => ({
        rolId: rol.id,
        permisoId: p.id,
        negocioId,
      })),
    });
  };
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

  it('cuenta todo el catálogo activo, sin el que agrupa variantes, y no mueve el stock', async () => {
    const yerba = await conStock('Yerba', 10);
    await crear('Remera', {
      variantes: {
        atributos: ['Talle'],
        combinaciones: [{ valores: ['S'] }, { valores: ['M'] }],
      },
    });
    const { id: viejo } = await crear('Viejo');
    await prisma.producto.update({
      where: { id: viejo },
      data: { activo: false },
    });

    const id = await iniciado({ observacion: '  Cierre de mes ' });
    expect(await ver(id)).toMatchObject({
      estado: 'EN_CURSO',
      alcance: 'TOTAL',
      categoria: null,
      observacion: 'Cierre de mes',
      sucursal: { id: central, nombre: 'Centro' },
      iniciadoPor: 'dueno',
      productos: 3,
      contados: 0,
      veStock: true,
      puedeContar: true,
    });
    expect(await nombres(id)).toEqual(['Remera (S)', 'Remera (M)', 'Yerba']);

    const res = await contar(id, yerba, 7).expect(200);
    expect(res.body.producto).toMatchObject({
      contado: '7',
      stock: '10',
      contadores: ['dueno'],
    });
    await finalizar(id, { aunqueFalten: true }).expect(204);
    expect(await stockDe(yerba)).toBe(10);
    expect(
      await prisma.movimientoStock.count({
        where: { negocioId, tipo: { not: 'CARGA_INICIAL' } },
      }),
    ).toBe(0);
  });

  it('muestra la ubicación, también con la cantidad oculta, y busca y ordena por ella (HU-02-43)', async () => {
    const ubicar = (
      productoId: string,
      ubicacion: string,
      sucursalId = central,
    ) =>
      como(dueno)
        .put('/stock/ubicacion', { productoId, sucursalId, ubicacion })
        .expect(204);
    const { id: azucar } = await crear('Azúcar');
    const { id: cafe } = await crear('Café');
    const { id: yerba } = await crear('Yerba');
    await ubicar(cafe, 'Góndola 10');
    await ubicar(yerba, 'Góndola 9');
    await ubicar(azucar, 'Góndola 1', norte);

    const id = await iniciado({ ocultarStock: true });
    const { productos } = await lista(id, 'orden=ubicacion');
    expect(productos.map((p) => [p.nombre, p.ubicacion])).toEqual([
      ['Yerba', 'Góndola 9'],
      ['Café', 'Góndola 10'],
      ['Azúcar', null],
    ]);
    expect(productos[0]).not.toHaveProperty('stock');
    expect(await nombres(id, 'buscar=gondola 1')).toEqual(['Café']);
    expect(await nombres(id)).toEqual(['Azúcar', 'Café', 'Yerba']);
    const res = await contar(id, yerba, 2).expect(200);
    expect(res.body.producto.ubicacion).toBe('Góndola 9');
  });

  it('por categoría incluye las subcategorías y las variantes', async () => {
    const ropa = await crearCategoria('Ropa');
    const remeras = await crearCategoria('Remeras', ropa);
    const vacia = await crearCategoria('Vacía');
    await crear('Gorra', { categoriaId: ropa });
    await crear('Remera', {
      categoriaId: remeras,
      variantes: {
        atributos: ['Talle'],
        combinaciones: [{ valores: ['S'] }, { valores: ['M'] }],
      },
    });
    await crear('Yerba');

    const opciones = await como(dueno).get(`${RUTA}/opciones`).expect(200);
    expect(opciones.body).toEqual({
      total: 4,
      categorias: [
        { id: ropa, nombre: 'Ropa', productos: 3 },
        { id: remeras, nombre: 'Ropa › Remeras', productos: 2 },
        { id: vacia, nombre: 'Vacía', productos: 0 },
      ],
    });

    await iniciar({ alcance: 'CATEGORIA' }).expect(400);
    await iniciar({ alcance: 'CATEGORIA', categoriaId: vacia }).expect(409);
    const id = await iniciado({ alcance: 'CATEGORIA', categoriaId: ropa });
    expect(await nombres(id)).toEqual(['Gorra', 'Remera (S)', 'Remera (M)']);
    expect(await ver(id)).toMatchObject({ categoria: 'Ropa' });
  });

  it('por selección cuenta solo los elegidos, y rechaza los que no se cuentan', async () => {
    const { id: yerba } = await crear('Yerba', { sku: 'YER' });
    await crear('Azúcar', { sku: 'AZU' });
    const { id: remera } = await crear('Remera', {
      sku: 'REM',
      variantes: {
        atributos: ['Talle'],
        combinaciones: [{ valores: ['S'] }],
      },
    });

    const encontrados = await como(dueno)
      .get(`${RUTA}/productos?buscar=re`)
      .expect(200);
    expect(encontrados.body).toEqual([
      expect.objectContaining({ nombre: 'Remera', variante: 'S' }),
    ]);
    const escaneado = await como(dueno)
      .get(`${RUTA}/por-codigo?codigo=YER`)
      .expect(200);
    expect(escaneado.body).toEqual({
      id: yerba,
      sku: 'YER',
      nombre: 'Yerba',
      variante: null,
      unidadMedida: 'UNIDAD',
    });
    await como(dueno).get(`${RUTA}/por-codigo?codigo=REM`).expect(409);

    await iniciar({ alcance: 'SELECCION', productoIds: [] }).expect(400);
    await iniciar({ alcance: 'SELECCION', productoIds: [remera] }).expect(404);
    const id = await iniciado({ alcance: 'SELECCION', productoIds: [yerba] });
    expect(await nombres(id)).toEqual(['Yerba']);
  });

  it('escanear suma 1, y si el producto no estaba en la lista lo agrega', async () => {
    const { id: yerba } = await crear('Yerba', { codigosBarras: ['A-1'] });
    const { id: azucar } = await crear('Azúcar', { codigosBarras: ['B-1'] });
    const id = await iniciado({ alcance: 'SELECCION', productoIds: [yerba] });

    expect((await escanear(id, 'A-1').expect(200)).body).toMatchObject({
      agregado: false,
      producto: { id: yerba, contado: '1' },
    });
    expect((await escanear(id, 'A-1').expect(200)).body).toMatchObject({
      producto: { contado: '2' },
    });
    expect((await escanear(id, 'B-1').expect(200)).body).toMatchObject({
      agregado: true,
      producto: { id: azucar, contado: '1', agregado: true },
    });
    expect((await escanear(id, 'NADA').expect(404)).body.codigo).toBe(
      'CODIGO_SIN_PRODUCTO',
    );

    // Al borrar lo contado, el agregado sale de la lista y el otro queda pendiente.
    const res = await contar(id, azucar, null, 1).expect(200);
    expect(res.body).toEqual({ producto: null });
    await contar(id, yerba, null, 2).expect(200);
    expect((await lista(id)).productos).toEqual([
      expect.objectContaining({ id: yerba, contado: null, contadores: [] }),
    ]);
  });

  it('entre varias personas no se pierde nada y queda quién contó cada producto', async () => {
    const { id: yerba } = await crear('Yerba', { codigosBarras: ['A-1'] });
    const { id: azucar } = await crear('Azúcar', { codigosBarras: ['B-1'] });
    const encargado = await conRol('ENCARGADO', [central]);
    const id = await iniciado({ alcance: 'SELECCION', productoIds: [yerba] });

    // A la vez, también uno que ninguno de los dos tenía en la lista.
    const respuestas = await Promise.all(
      [dueno, encargado, dueno, encargado].flatMap((token) => [
        escanear(id, 'A-1', token),
        escanear(id, 'B-1', token),
      ]),
    );
    expect(respuestas.map((r) => r.status)).toEqual(Array(8).fill(200));
    const { productos } = await lista(id);
    expect(productos).toEqual([
      expect.objectContaining({
        id: azucar,
        contado: '4',
        contadores: ['dueno', 'encargado'],
      }),
      expect.objectContaining({
        id: yerba,
        contado: '4',
        contadores: ['dueno', 'encargado'],
      }),
    ]);

    // Escribir encima de lo que contó otro se avisa antes.
    const res = await contar(id, yerba, 9, null, encargado).expect(409);
    expect(res.body).toMatchObject({ codigo: 'CONTEO_CAMBIO', contado: '4' });
    expect(res.body.message).toContain('ahora dice 4 unidades');
    await contar(id, yerba, 9, 4, encargado).expect(200);
  });

  it('la diferencia sale de lo que había al contarlo, aunque después se mueva', async () => {
    const yerba = await conStock('Yerba', 10);
    const id = await iniciado();
    await contar(id, yerba, 8).expect(200);
    await como(dueno)
      .post('/stock/ajustes', {
        sucursalId: central,
        productoId: yerba,
        operacion: 'RESTAR',
        motivo: 'OTRO',
        cantidad: 3,
        stockActual: 10,
      })
      .expect(200);
    expect((await lista(id)).productos[0]).toMatchObject({
      contado: '8',
      stock: '10',
    });
  });

  it('las cantidades respetan la unidad de medida; contar 0 vale', async () => {
    const { id: yerba } = await crear('Yerba');
    const { id: queso } = await crear('Queso', { unidadMedida: 'KG' });
    const id = await iniciado();
    await contar(id, yerba, 1.5).expect(400);
    await contar(id, yerba, -1).expect(400);
    await contar(id, queso, 1.2345).expect(400);
    await contar(id, queso, 1.25).expect(200);
    await contar(id, yerba, 0).expect(200);
    expect(await ver(id)).toMatchObject({ productos: 2, contados: 2 });
    await finalizar(id).expect(204);
  });

  it('oculta la cantidad del sistema a todos mientras se cuenta y después la ve quien aprueba', async () => {
    const yerba = await conStock('Yerba', 10);
    await conRol('EMPLEADO', [central]);
    await darPermisos('EMPLEADO', ['recuentos.hacer', 'stock.ver']);
    const empleado = (
      await servidor()
        .post('/api/auth/login')
        .send({ email: `empleado${DOMINIO}`, password })
        .expect(200)
    ).body.token as string;
    const id = await iniciado({ ocultarStock: true });
    for (const token of [dueno, empleado]) {
      expect(await ver(id, token)).toMatchObject({ veStock: false });
      const { productos } = await lista(id, '', token);
      expect(productos[0]).not.toHaveProperty('stock');
    }
    const res = await contar(id, yerba, 9, null, empleado).expect(200);
    expect(res.body.producto).not.toHaveProperty('stock');
    await finalizar(id, {}, empleado).expect(204);
    expect((await lista(id)).productos[0].stock).toBe('10');
    expect((await lista(id, '', empleado)).productos[0]).not.toHaveProperty(
      'stock',
    );

    // El filtro tampoco le dice cuáles no coinciden.
    await como(empleado)
      .get(`${RUTA}/${id}/productos?avance=CON_DIFERENCIA`)
      .expect(403);
    await descartar(id, empleado).expect(403);
    await descartar(id).expect(204);

    // Sin permiso para ver el stock se puede contar, pero no se ve en ningún recuento.
    await darPermisos('EMPLEADO', ['recuentos.hacer']);
    const otro = await iniciado();
    expect((await lista(otro)).productos[0].stock).toBe('10');
    expect((await lista(otro, '', empleado)).productos[0]).not.toHaveProperty(
      'stock',
    );
  });

  it('antes de finalizar muestra los que faltan y pide confirmarlo', async () => {
    const { id: yerba } = await crear('Yerba');
    await crear('Azúcar');
    const id = await iniciado();
    await finalizar(id, { aunqueFalten: true }).expect(409);
    await contar(id, yerba, 3).expect(200);

    expect(await nombres(id, 'avance=SIN_CONTAR')).toEqual(['Azúcar']);
    expect(await nombres(id, 'avance=CONTADOS')).toEqual(['Yerba']);
    expect(await nombres(id, 'buscar=yer')).toEqual(['Yerba']);
    expect((await finalizar(id).expect(409)).body).toMatchObject({
      codigo: 'PRODUCTOS_SIN_CONTAR',
      sinContar: 1,
    });
    await finalizar(id, { aunqueFalten: true }).expect(204);
    expect(await ver(id)).toMatchObject({
      estado: 'FINALIZADO',
      cerradoPor: 'dueno',
      contados: 1,
      puedeContar: false,
    });
    expect((await contar(id, yerba, 4, 3).expect(409)).body.codigo).toBe(
      'RECUENTO_CERRADO',
    );
    await cancelar(id).expect(409);

    const registros = await prisma.auditoria.findMany({
      where: { negocioId, accion: { startsWith: 'recuento.' } },
      orderBy: { creadoEn: 'asc' },
    });
    expect(registros.map((r) => r.accion)).toEqual([
      'recuento.iniciar',
      'recuento.finalizar',
    ]);
  });

  it('no deja un producto en dos recuentos en curso de la misma sucursal', async () => {
    const { id: yerba } = await crear('Yerba', { sku: 'YER' });
    const { id: azucar } = await crear('Azúcar', { sku: 'AZU' });
    const primero = await iniciado({
      alcance: 'SELECCION',
      productoIds: [yerba],
    });
    expect((await iniciar().expect(409)).body).toMatchObject({
      codigo: 'OTRO_RECUENTO_EN_CURSO',
      recuentoId: primero,
    });
    const segundo = await iniciado({
      alcance: 'SELECCION',
      productoIds: [azucar],
    });
    await escanear(segundo, 'YER').expect(409);
    // En otra sucursal, sí.
    await iniciado({ sucursalId: norte });

    await cancelar(primero).expect(204);
    await escanear(segundo, 'YER').expect(200);
    expect(await ver(primero)).toMatchObject({ estado: 'CANCELADO' });

    // Si dos los inician a la vez, queda uno solo.
    await cancelar(segundo).expect(204);
    const aLaVez = await Promise.all([iniciar(), iniciar()]);
    expect(aLaVez.map((r) => r.status).toSorted((a, b) => a - b)).toEqual([
      201, 409,
    ]);
  });

  it('uno desactivado después de iniciarlo se puede seguir contando', async () => {
    const { id: yerba } = await crear('Yerba', { sku: 'YER' });
    const { id: azucar } = await crear('Azúcar', { sku: 'AZU' });
    const id = await iniciado({ alcance: 'SELECCION', productoIds: [yerba] });
    await prisma.producto.updateMany({
      where: { id: { in: [yerba, azucar] } },
      data: { activo: false },
    });
    await escanear(id, 'YER').expect(200);
    await escanear(id, 'AZU').expect(409);
  });

  it('respeta el plan, los permisos, las sucursales y la empresa', async () => {
    const { id: yerba } = await crear('Yerba');
    const encargado = await conRol('ENCARGADO', [norte]);
    const empleado = await conRol('EMPLEADO', [central]);
    const id = await iniciado();

    await como(empleado).get(RUTA).expect(403);
    await iniciar({}, empleado).expect(403);
    // El encargado, solo en su sucursal.
    await iniciar({}, encargado).expect(403);
    await como(encargado).get(`${RUTA}/${id}`).expect(404);
    await contar(id, yerba, 1, null, encargado).expect(404);
    const suyo = await iniciado({ sucursalId: norte }, encargado);
    const listado = await como(encargado).get(RUTA).expect(200);
    expect(listado.body).toMatchObject({
      total: 1,
      recuentos: [{ id: suyo, productos: 1, contados: 0 }],
    });
    expect(
      (await como(dueno).get(`${RUTA}?estado=EN_CURSO`).expect(200)).body.total,
    ).toBe(2);

    const ajeno = await registrar('ajeno');
    const otraEmpresa = await crearEmpresa(ajeno, 'Otra');
    await prisma.suscripcion.update({
      where: { negocioId: otraEmpresa },
      data: { plan: { connect: { codigo: 'INTERMEDIO' } } },
    });
    await como(ajeno).get(`${RUTA}/${id}`).expect(404);
    await cancelar(id, ajeno).expect(404);
    await iniciar({}, ajeno).expect(403);

    await cambiarPlan('INTERMEDIO');
    await como(dueno).get(RUTA).expect(200);
    await cambiarPlan('BASICO');
    expect((await iniciar().expect(403)).body.codigo).toBe(
      'FUNCION_NO_INCLUIDA',
    );
  });

  describe('revisión de un recuento finalizado (HU-02-34)', () => {
    // Yerba: faltan 2. Azúcar: sobran 3. Fideos: coincide. Sal: sin contar.
    const finalizado = async (datos: object = {}) => {
      const yerba = await conStock('Yerba', 10, { precioCosto: 50 });
      const azucar = await conStock('Azúcar', 5);
      const fideos = await conStock('Fideos', 4, { precioCosto: 20 });
      const sal = await conStock('Sal', 7, { precioCosto: 10 });
      const id = await iniciado(datos);
      await contar(id, yerba, 8).expect(200);
      await contar(id, azucar, 8).expect(200);
      await contar(id, fideos, 4).expect(200);
      await finalizar(id, { aunqueFalten: true }).expect(204);
      return { id, yerba, azucar, fideos, sal };
    };

    it('muestra lo contado, lo esperado, la diferencia y su valor a costo', async () => {
      const { id, yerba } = await finalizado();
      expect(await ver(id)).toMatchObject({
        puedeResolver: true,
        diferencias: {
          faltan: 1,
          sobran: 1,
          ajustados: 0,
          sinCosto: 1,
          valorFaltante: '100',
          valorSobrante: '0',
        },
      });
      const { productos } = await lista(id, 'avance=CON_DIFERENCIA');
      expect(productos).toMatchObject([
        { nombre: 'Azúcar', contado: '8', stock: '5', hay: '5', costo: null },
        { id: yerba, contado: '8', stock: '10', hay: '10', costo: '50' },
      ]);
    });

    it('al aprobar ajusta todas las diferencias, vinculadas al recuento', async () => {
      const { id, yerba, azucar, fideos, sal } = await finalizado();
      expect((await aprobar(id)).body).toEqual({
        ajustados: 2,
        enNegativo: 0,
      });
      expect(
        await Promise.all([yerba, azucar, fideos, sal].map((p) => stockDe(p))),
      ).toEqual([8, 8, 4, 7]);
      const movimientos = await prisma.movimientoStock.findMany({
        where: { recuentoId: id },
      });
      expect(movimientos).toHaveLength(2);
      for (const movimiento of movimientos) {
        expect(movimiento).toMatchObject({
          tipo: 'AJUSTE',
          motivo: 'DIFERENCIA_DE_RECUENTO',
          autor: 'dueno',
        });
      }
      const historial = await como(dueno).get('/stock/movimientos').expect(200);
      expect(historial.body.movimientos[0].recuentoId).toBe(id);
      const suyos = await como(dueno)
        .get(`/productos/${yerba}/movimientos`)
        .expect(200);
      expect(suyos.body.movimientos[0].recuentoId).toBe(id);

      // El valor queda con el costo de ese momento.
      await prisma.producto.update({
        where: { id: yerba },
        data: { precioCosto: 999 },
      });
      expect(await ver(id)).toMatchObject({
        estado: 'APROBADO',
        resueltoPor: 'dueno',
        puedeResolver: false,
        diferencias: { faltan: 1, sobran: 1, valorFaltante: '100' },
      });

      // Una sola vez.
      expect((await aprobar(id)).status).toBe(409);
      await descartar(id).expect(409);
      expect((await recontar(id, [yerba])).status).toBe(409);
      expect(await stockDe(yerba)).toBe(8);
      expect(
        await prisma.auditoria.count({
          where: { negocioId, accion: 'recuento.aprobar' },
        }),
      ).toBe(1);
    });

    it('si dos lo aprueban a la vez, se ajusta una sola vez', async () => {
      const { id, yerba } = await finalizado();
      const respuestas = await Promise.all([aprobar(id), aprobar(id)]);
      expect(respuestas.map((r) => r.status).toSorted((a, b) => a - b)).toEqual(
        [200, 409],
      );
      expect(await stockDe(yerba)).toBe(8);
    });

    it('cuenta lo que se movió después de contar cada producto', async () => {
      const { id, yerba } = await finalizado();
      await ajustar(yerba, 'SUMAR', 5, 10);
      const { productos } = await lista(id, 'buscar=yerba');
      expect(productos[0]).toMatchObject({
        contado: '8',
        stock: '10',
        hay: '15',
        ajustado: false,
      });
      expect((await aprobar(id)).status).toBe(200);
      // 15 que había menos los 2 que faltaban.
      expect(await stockDe(yerba)).toBe(13);
    });

    it('avisa si a un producto ya se le ajustó el stock después de contarlo', async () => {
      const { id, yerba, fideos } = await finalizado();
      await ajustar(yerba, 'FIJAR', 8, 10, 'DIFERENCIA_DE_RECUENTO');
      // Coincidía: al aprobar no se mueve.
      await ajustar(fideos, 'RESTAR', 1, 4, 'ERROR_DE_CARGA');
      expect(await ver(id)).toMatchObject({ diferencias: { ajustados: 1 } });
      expect(await nombres(id, 'avance=AJUSTADOS')).toEqual(['Yerba']);
      const rechazo = await aprobar(id);
      expect(rechazo.status).toBe(409);
      expect(rechazo.body).toMatchObject({
        codigo: 'PRODUCTOS_AJUSTADOS',
        ajustados: 1,
      });
      expect(await stockDe(yerba)).toBe(8);

      // Al volver a contarlo, coincide.
      expect((await recontar(id, [yerba])).status).toBe(204);
      await contar(id, yerba, 8).expect(200);
      await finalizar(id, { aunqueFalten: true }).expect(204);
      expect((await aprobar(id)).status).toBe(200);
      expect(await stockDe(yerba)).toBe(8);
    });

    it('avisa también si lo que faltaba ya se registró como merma', async () => {
      const { id, yerba } = await finalizado();
      await como(dueno)
        .post('/stock/mermas', {
          sucursalId: central,
          tipo: 'ROTURA',
          productos: [{ productoId: yerba, cantidad: 2 }],
        })
        .expect(204);
      expect(await nombres(id, 'avance=AJUSTADOS')).toEqual(['Yerba']);
      expect((await aprobar(id)).body.codigo).toBe('PRODUCTOS_AJUSTADOS');
      expect(await stockDe(yerba)).toBe(8);
    });

    it('lo que no llegó en una transferencia no cuenta como corrección', async () => {
      const { id, yerba } = await finalizado();
      await prisma.suscripcion.update({
        where: { negocioId },
        data: { plan: { connect: { codigo: 'COMPLETO' } } },
      });
      const sur = await como(dueno)
        .post('/sucursales', { nombre: 'Sur' })
        .expect(201);
      const enviada = await como(dueno)
        .post('/stock/transferencias', {
          origenId: central,
          destinoId: sur.body.id as string,
          productos: [{ productoId: yerba, cantidad: 2 }],
        })
        .expect(201);
      await como(dueno)
        .post(`/stock/transferencias/${enviada.body.id}/recepcion`, {
          diferencias: [
            {
              productoId: yerba,
              recibida: 1,
              motivo: 'ROTURA',
              destino: 'MERMA',
            },
          ],
        })
        .expect(204);
      expect(await nombres(id, 'avance=AJUSTADOS')).toEqual([]);
      // Había 10 y se contaron 8: la diferencia se resta de los 8 que quedaron.
      expect((await aprobar(id)).status).toBe(200);
      expect(await stockDe(yerba)).toBe(6);
    });

    it('una corrección anulada no cuenta; anular una anterior al conteo, sí', async () => {
      const yerba = await conStock('Yerba', 10);
      const te = await conStock('Té', 10);
      const anular = async (productoId: string) => {
        const { id } = await prisma.movimientoStock.findFirstOrThrow({
          where: { productoId, tipo: 'AJUSTE' },
        });
        await como(dueno)
          .post(`/stock/movimientos/${id}/anulacion`, { motivo: 'Error' })
          .expect(200);
      };
      // Estaba mal cargado desde antes de contar, y eso es lo que falta.
      await ajustar(te, 'SUMAR', 2, 10);
      const id = await iniciado();
      await contar(id, yerba, 8).expect(200);
      await contar(id, te, 10).expect(200);
      await finalizar(id).expect(204);
      await ajustar(yerba, 'FIJAR', 8, 10, 'DIFERENCIA_DE_RECUENTO');
      expect(await nombres(id, 'avance=AJUSTADOS')).toEqual(['Yerba']);
      await anular(yerba);
      expect(await nombres(id, 'avance=AJUSTADOS')).toEqual([]);
      await anular(te);
      expect(await nombres(id, 'avance=AJUSTADOS')).toEqual(['Té']);
      expect((await aprobar(id)).body).toMatchObject({
        codigo: 'PRODUCTOS_AJUSTADOS',
        ajustados: 1,
      });
    });

    it('respeta la regla de stock negativo y no ajusta ninguno', async () => {
      const yerba = await conStock('Yerba', 10);
      const azucar = await conStock('Azúcar', 5);
      const id = await iniciado();
      await contar(id, yerba, 0).expect(200);
      await contar(id, azucar, 8).expect(200);
      await finalizar(id).expect(204);
      await ajustar(yerba, 'RESTAR', 4, 10);
      const rechazo = await aprobar(id);
      expect(rechazo.body.codigo).toBe('STOCK_INSUFICIENTE');
      expect(await stockDe(azucar)).toBe(5);
      expect(await ver(id)).toMatchObject({ estado: 'FINALIZADO' });

      await prisma.negocio.update({
        where: { id: negocioId },
        data: { stockNegativo: 'PERMITIR_CON_AVISO' },
      });
      expect((await aprobar(id)).body).toEqual({ ajustados: 2, enNegativo: 1 });
      expect(await stockDe(yerba)).toBe(-4);
    });

    it('permite pedir que se vuelvan a contar algunos', async () => {
      const { id, yerba, azucar } = await finalizado({ ocultarStock: true });
      const revisado = await finalizadoEn(id);
      const { id: ajeno } = await crear('Harina');
      expect((await recontar(id, [ajeno])).status).toBe(404);
      expect((await recontar(id, [])).status).toBe(400);
      expect((await recontar(id, [yerba])).status).toBe(204);

      expect(await ver(id)).toMatchObject({
        estado: 'EN_CURSO',
        cerradoPor: null,
        contados: 2,
        // Se vuelve a ocultar.
        veStock: false,
        diferencias: null,
        puedeContar: true,
        puedeResolver: false,
      });
      const { productos } = await lista(id, 'buscar=yerba');
      expect(productos[0]).toMatchObject({
        contado: null,
        contadores: [],
        recontar: true,
      });
      expect((await aprobar(id)).status).toBe(409);
      await contar(id, yerba, 9).expect(200);
      await finalizar(id, { aunqueFalten: true }).expect(204);

      // Con lo que se había visto antes no se puede aprobar.
      const viejo = await aprobar(id, { finalizadoEn: revisado });
      expect(viejo.status).toBe(409);
      expect(viejo.body.codigo).toBe('RECUENTO_CAMBIO');
      expect((await aprobar(id)).status).toBe(200);
      expect(await stockDe(yerba)).toBe(9);
      expect(await stockDe(azucar)).toBe(8);
    });

    it('descartarlo no cambia el stock y libera los productos', async () => {
      const { id, yerba } = await finalizado();
      // Sin resolverlo, la diferencia se podría ajustar dos veces.
      expect((await iniciar().expect(409)).body).toMatchObject({
        codigo: 'OTRO_RECUENTO_EN_CURSO',
        recuentoId: id,
      });
      await descartar(id).expect(204);
      expect(await stockDe(yerba)).toBe(10);
      expect(await ver(id)).toMatchObject({
        estado: 'DESCARTADO',
        resueltoPor: 'dueno',
        diferencias: { faltan: 1 },
      });
      expect((await aprobar(id)).status).toBe(409);
      await iniciado();
    });

    it('lo resuelve solo quien puede aprobar y ver el stock; el costo, quien tiene permiso', async () => {
      const { id, yerba } = await finalizado();
      const encargado = await conRol('ENCARGADO', [central]);
      const deNorte = await conRol('EMPLEADO', [norte]);
      const intentos = async (token: string) => [
        (await aprobar(id, {}, token)).status,
        (await recontar(id, [yerba], token)).status,
        (await descartar(id, token)).status,
      ];

      await darPermisos('ENCARGADO', ['recuentos.hacer', 'stock.ver']);
      expect(await intentos(encargado)).toEqual([403, 403, 403]);
      const visto = await ver(id, encargado);
      expect(visto).toMatchObject({ puedeResolver: false });
      expect(visto.diferencias).toEqual({ faltan: 1, sobran: 1, ajustados: 0 });
      expect((await lista(id, '', encargado)).productos[0]).not.toHaveProperty(
        'costo',
      );

      // A ciegas no se aprueba.
      await darPermisos('ENCARGADO', ['recuentos.hacer', 'recuentos.aprobar']);
      expect(await intentos(encargado)).toEqual([403, 403, 403]);
      expect(await ver(id, encargado)).toMatchObject({
        puedeResolver: false,
        diferencias: null,
      });

      // De otra sucursal.
      await darPermisos('EMPLEADO', [
        'recuentos.hacer',
        'recuentos.aprobar',
        'stock.ver',
      ]);
      expect(await intentos(deNorte)).toEqual([404, 404, 404]);
      expect(await stockDe(yerba)).toBe(10);

      await darPermisos('ENCARGADO', [
        'recuentos.hacer',
        'recuentos.aprobar',
        'stock.ver',
      ]);
      expect((await aprobar(id, {}, encargado)).status).toBe(200);
      expect(await stockDe(yerba)).toBe(8);
    });
  });
});
