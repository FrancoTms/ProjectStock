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

type Marca = { id: string; nombre: string; productos: number };
type Producto = {
  id: string;
  marca: { id: string; nombre: string } | null;
  actualizadoEn: string;
};

describe('Marcas de productos (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@marcas-e2e.test';
  const SUFIJO = ' marcas-e2e';
  const NO_EXISTE = '00000000-0000-4000-8000-000000000000';
  const password = 'Segura123';

  let dueno: string;
  let negocioId: string;

  const servidor = () => request(app.getHttpServer());
  const pedir = (
    metodo: 'get' | 'post' | 'patch' | 'delete',
    ruta: string,
    token = dueno,
  ) =>
    servidor()[metodo](`/api${ruta}`).set('Authorization', `Bearer ${token}`);

  const alta = (nombre: string, datos: object = {}, token = dueno) =>
    pedir('post', '/productos', token).send({ ...BASE, nombre, ...datos });
  const crear = async (nombre: string, datos: object = {}, token = dueno) =>
    (await alta(nombre, datos, token).expect(201)).body as Producto;
  const editarProducto = async (id: string, datos: object) => {
    const { body } = await pedir('get', `/productos/${id}`).expect(200);
    const { actualizadoEn } = body as Producto;
    return pedir('patch', `/productos/${id}`).send({
      ...BASE,
      nombre: 'Producto',
      actualizadoEn,
      ...datos,
    });
  };
  const listar = async (token = dueno) =>
    (await pedir('get', '/marcas', token).expect(200)).body as Marca[];
  const nombres = async () => (await listar()).map((m) => m.nombre);
  const productosDe = async (filtros: object, token = dueno) => {
    const res = await pedir('get', '/productos', token)
      .query(filtros)
      .expect(200);
    return (res.body.productos as { nombre: string }[]).map((p) => p.nombre);
  };
  const BASE = { unidadMedida: 'UNIDAD', precioVenta: 100 };
  const REMERA = {
    variantes: {
      atributos: ['Talle'],
      combinaciones: [{ valores: ['M'] }, { valores: ['L'] }],
    },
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
    const res = await pedir('post', '/empresas', token)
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
    negocioId = await crearEmpresa(dueno, 'Tienda');
    await prisma.suscripcion.update({
      where: { negocioId },
      data: { plan: { connect: { codigo: 'COMPLETO' } } },
    });
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  it('crea la marca al guardar el producto y después reutiliza la que existe', async () => {
    const primero = await crear('Zapatilla', { marca: '  Nike   Air ' });
    expect(primero.marca).toEqual({
      id: expect.any(String),
      nombre: 'Nike Air',
    });
    const segundo = await crear('Botín', { marca: 'NIKE AIR' });
    expect(segundo.marca).toEqual(primero.marca);
    await crear('Sin marca', { marca: '  ' });
    await crear('Pelota', { marca: 'Adidas' });
    expect(await listar()).toEqual([
      { id: expect.any(String), nombre: 'Adidas', productos: 1 },
      { id: primero.marca!.id, nombre: 'Nike Air', productos: 2 },
    ]);
  });

  it('dos altas a la vez con la misma marca nueva no la repiten', async () => {
    const creados = await Promise.all(
      ['Nike', 'nike', 'NIKE'].map((marca, i) => crear(`P${i}`, { marca })),
    );
    expect(new Set(creados.map((p) => p.marca?.id)).size).toBe(1);
    expect(await listar()).toHaveLength(1);
  });

  it('si el alta se rechaza, no queda la marca', async () => {
    await crear('Uno', { sku: 'A1' });
    await alta('Dos', { sku: 'A1', marca: 'Nike' }).expect(409);
    const larga = await alta('Tres', { marca: 'x'.repeat(61) }).expect(400);
    expect(larga.body.message).toEqual([
      'La marca no puede superar los 60 caracteres',
    ]);
    await alta('Cuatro', { marca: 5 }).expect(400);
    expect(await listar()).toEqual([]);
  });

  it('la marca se cambia, se conserva y se quita al editar el producto', async () => {
    const { id } = await crear('Producto', { marca: 'Nike' });
    const cambiada = await editarProducto(id, { marca: 'Puma' });
    expect(cambiada.status).toBe(200);
    expect(cambiada.body.marca).toMatchObject({ nombre: 'Puma' });
    const igual = await editarProducto(id, { precioVenta: 200 });
    expect(igual.body.marca).toMatchObject({ nombre: 'Puma' });
    const detalle = await pedir('get', `/productos/${id}/detalle`).expect(200);
    expect(detalle.body.marca).toMatchObject({ nombre: 'Puma' });
    const sin = await editarProducto(id, { marca: '' });
    expect(sin.body.marca).toBeNull();
    // Las que quedan sin productos no se borran solas.
    expect(await nombres()).toEqual(['Nike', 'Puma']);
  });

  it('el listado se filtra por marca, junto con los demás filtros', async () => {
    const { marca } = await crear('Remera', { ...REMERA, marca: 'Nike' });
    const { id } = await crear('Zapatilla', { marca: 'Nike' });
    await crear('Remera lisa', { marca: 'Puma' });
    await crear('Remera sin marca');
    await pedir('patch', `/productos/${id}/estado`)
      .send({ activo: false })
      .expect(200);
    const filtro = { marca: marca!.id };
    expect(await productosDe(filtro)).toEqual(['Remera']);
    expect(await productosDe({ ...filtro, estado: 'todos' })).toEqual([
      'Remera',
      'Zapatilla',
    ]);
    expect(await productosDe({ ...filtro, buscar: 'zapa' })).toEqual([]);
    expect(await productosDe({ marca: NO_EXISTE })).toEqual([]);
    expect(await productosDe({ marca: '' })).toHaveLength(3);
    await pedir('get', '/productos').query({ marca: 'x' }).expect(400);
    // Con variantes cuenta uno solo: la marca es del producto que las agrupa.
    expect(await listar()).toEqual([
      { id: marca!.id, nombre: 'Nike', productos: 2 },
      { id: expect.any(String), nombre: 'Puma', productos: 1 },
    ]);
  });

  it('cambia el nombre de una marca sin repetir otra', async () => {
    const { marca } = await crear('Zapatilla', { marca: 'nike' });
    await crear('Botín', { marca: 'Puma' });
    const editar = (nombre: unknown) =>
      pedir('patch', `/marcas/${marca!.id}`).send({ nombre });
    // La misma, con otras mayúsculas.
    await editar(' Nike ').expect(200, { id: marca!.id, nombre: 'Nike' });
    const repetida = await editar('PUMA').expect(409);
    expect(repetida.body.message).toBe('Ya hay una marca "Puma"');
    await editar(' ').expect(400);
    await editar(undefined).expect(400);
    expect(await nombres()).toEqual(['Nike', 'Puma']);
  });

  it('una marca con productos no se elimina, aunque estén inactivos', async () => {
    const { id, marca } = await crear('Producto', { marca: 'Nike' });
    await pedir('patch', `/productos/${id}/estado`)
      .send({ activo: false })
      .expect(200);
    const res = await pedir('delete', `/marcas/${marca!.id}`).expect(409);
    expect(res.body.message).toBe(
      'No se puede eliminar "Nike": tiene 1 producto. Primero cambiales la marca',
    );
    await editarProducto(id, { marca: null });
    await pedir('delete', `/marcas/${marca!.id}`).expect(204);
    await pedir('delete', `/marcas/${marca!.id}`).expect(404);
    await pedir('delete', '/marcas/x').expect(404);
    expect(await listar()).toEqual([]);
  });

  it('las crea y las cambia quien puede editar productos', async () => {
    const { marca } = await crear('Zapatilla', { marca: 'Nike' });
    const encargado = await conRol('ENCARGADO');
    const empleado = await conRol('EMPLEADO');
    await crear('Botín', { marca: 'Puma' }, encargado);
    await pedir('patch', `/marcas/${marca!.id}`, encargado)
      .send({ nombre: 'Nike Air' })
      .expect(200);
    expect(await listar(empleado)).toHaveLength(2);
    await pedir('patch', `/marcas/${marca!.id}`, empleado)
      .send({ nombre: 'Otra' })
      .expect(403);
    await pedir('delete', `/marcas/${marca!.id}`, empleado).expect(403);
  });

  it('cada empresa tiene las suyas', async () => {
    const { marca } = await crear('Zapatilla', { marca: 'Nike' });
    const otro = await registrar('otro');
    await crearEmpresa(otro, 'Otra');
    const ajena = await crear('Botín', { marca: 'Nike' }, otro);
    expect(ajena.marca!.id).not.toBe(marca!.id);
    expect(await productosDe({ marca: marca!.id }, otro)).toEqual([]);
    await pedir('patch', `/marcas/${marca!.id}`, otro)
      .send({ nombre: 'Mía' })
      .expect(404);
    await pedir('delete', `/marcas/${marca!.id}`, otro).expect(404);
    expect(await nombres()).toEqual(['Nike']);
  });

  it('deja los cambios en el registro de actividad', async () => {
    const { id, marca } = await crear('Producto', { marca: 'Nike' });
    await editarProducto(id, { marca: 'Puma' });
    await pedir('patch', `/marcas/${marca!.id}`)
      .send({ nombre: 'Nike Air' })
      .expect(200);
    await pedir('delete', `/marcas/${marca!.id}`).expect(204);
    const registros = await prisma.auditoria.findMany({
      where: { negocioId },
      select: { accion: true, entidad: true },
    });
    expect(registros).toEqual(
      expect.arrayContaining([
        { accion: 'marca.crear', entidad: 'Nike' },
        { accion: 'marca.crear', entidad: 'Puma' },
        { accion: 'marca.editar', entidad: 'Nike' },
        { accion: 'marca.eliminar', entidad: 'Nike Air' },
        { accion: 'producto.editar', entidad: 'Producto' },
      ]),
    );
  });
});
