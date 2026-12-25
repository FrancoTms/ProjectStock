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
  stock?: string | null;
  contadores: string[];
  agregado: boolean;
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
});
