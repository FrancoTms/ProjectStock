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

type Fila = { id: string; nombre: string; productos: number };
type Categoria = Fila & { subcategorias: Fila[] };

describe('Categorías de productos (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@categorias-e2e.test';
  const SUFIJO = ' categorias-e2e';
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

  const crear = async (
    nombre: string,
    categoriaPadreId?: string,
    token = dueno,
  ) => {
    const res = await pedir('post', '/categorias', token)
      .send({ nombre, categoriaPadreId })
      .expect(201);
    return res.body.id as string;
  };
  const editar = (id: string, datos: object) =>
    pedir('patch', `/categorias/${id}`).send(datos);
  const listar = async (token = dueno) =>
    (await pedir('get', '/categorias', token).expect(200)).body as Categoria[];
  const crearProducto = async (nombre: string, datos: object = {}) => {
    const res = await pedir('post', '/productos')
      .send({ nombre, unidadMedida: 'UNIDAD', precioVenta: 100, ...datos })
      .expect(201);
    return res.body as { id: string; categoriaId: string | null };
  };
  const productosDe = async (categoria: string, token = dueno) => {
    const res = await pedir('get', '/productos', token)
      .query({ categoria })
      .expect(200);
    return (res.body.productos as { nombre: string }[]).map((p) => p.nombre);
  };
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

  it('crea categorías y subcategorías, y las lista por nombre', async () => {
    const ropa = await crear('  Ropa   de verano ');
    const remeras = await crear('Remeras', ropa);
    await crear('Buzos', ropa);
    await crear('Calzado');
    await crearProducto('Lisa', { categoriaId: remeras });
    const datos = { id: expect.any(String), productos: 0 };
    expect(await listar()).toEqual([
      { ...datos, nombre: 'Calzado', subcategorias: [] },
      {
        ...datos,
        nombre: 'Ropa de verano',
        subcategorias: [
          { ...datos, nombre: 'Buzos' },
          { id: remeras, nombre: 'Remeras', productos: 1 },
        ],
      },
    ]);
  });

  describe('nombres repetidos', () => {
    it('no se admiten en el mismo nivel, sin distinguir mayúsculas ni tildes', async () => {
      const ropa = await crear('Ropa');
      await crear('Niños', ropa);
      const igual = await pedir('post', '/categorias')
        .send({ nombre: 'ROPA' })
        .expect(409);
      expect(igual.body.message).toBe('Ya hay una categoría "Ropa"');
      const hija = await pedir('post', '/categorias')
        .send({ nombre: 'niños', categoriaPadreId: ropa })
        .expect(409);
      expect(hija.body.message).toBe(
        '"Ropa" ya tiene una subcategoría "Niños"',
      );
    });

    it('se admiten en otro nivel o dentro de otra categoría', async () => {
      const ropa = await crear('Ropa');
      const calzado = await crear('Calzado');
      await crear('Niños', ropa);
      await crear('Niños', calzado);
      await crear('Niños');
      await crear('Ropa', ropa);
    });

    it('se controlan al renombrar y al cambiar de nivel', async () => {
      const ropa = await crear('Ropa');
      const calzado = await crear('Calzado');
      const ninos = await crear('Niños', ropa);
      await crear('Niños', calzado);
      await editar(calzado, { nombre: 'ropa' }).expect(409);
      await editar(ninos, { categoriaPadreId: calzado }).expect(409);
      // Corregir la propia no choca consigo misma.
      await editar(ropa, { nombre: 'ROPA' }).expect(200);
    });

    it('dos altas a la vez no lo repiten', async () => {
      const respuestas = await Promise.all(
        [1, 2, 3].map(() =>
          pedir('post', '/categorias').send({ nombre: 'Ropa' }),
        ),
      );
      expect(respuestas.map((r) => r.status).toSorted()).toEqual([
        201, 409, 409,
      ]);
    });
  });

  describe('niveles', () => {
    it('una subcategoría no puede tener subcategorías', async () => {
      const remeras = await crear('Remeras', await crear('Ropa'));
      const res = await pedir('post', '/categorias')
        .send({ nombre: 'Lisas', categoriaPadreId: remeras })
        .expect(409);
      expect(res.body.message).toContain('ya es una subcategoría');
    });

    it('no puede quedar dentro de sí misma ni de una de sus hijas', async () => {
      const ropa = await crear('Ropa');
      const remeras = await crear('Remeras', ropa);
      const propia = await editar(ropa, { categoriaPadreId: ropa }).expect(400);
      expect(propia.body.message).toContain('de sí misma');
      await editar(ropa, { categoriaPadreId: remeras }).expect(409);
      // Tampoco dentro de otra: serían tres niveles.
      const otra = await crear('Indumentaria');
      const res = await editar(ropa, { categoriaPadreId: otra }).expect(409);
      expect(res.body.message).toContain('tiene subcategorías');
    });

    it('se puede pasar de una categoría a otra y a principal', async () => {
      const ropa = await crear('Ropa');
      const calzado = await crear('Calzado');
      const medias = await crear('Medias', ropa);
      await editar(medias, { categoriaPadreId: calzado }).expect(200);
      // Solo con el nombre, sigue donde estaba.
      const { body } = await editar(medias, { nombre: 'Soquetes' }).expect(200);
      expect(body).toEqual({
        id: medias,
        nombre: 'Soquetes',
        categoriaPadreId: calzado,
      });
      await editar(medias, { categoriaPadreId: null }).expect(200);
      expect((await listar()).map((c) => c.nombre)).toEqual([
        'Calzado',
        'Ropa',
        'Soquetes',
      ]);
    });
  });

  describe('eliminar', () => {
    it('borra la que está vacía', async () => {
      const ropa = await crear('Ropa');
      await pedir('delete', `/categorias/${ropa}`).expect(204);
      expect(await listar()).toEqual([]);
      await pedir('delete', `/categorias/${ropa}`).expect(404);
    });

    it('con productos o subcategorías, recién después de reasignarlos', async () => {
      const ropa = await crear('Ropa');
      const remeras = await crear('Remeras', ropa);
      const otros = await crear('Otros');
      await crearProducto('Campera', { categoriaId: ropa });
      const viejo = await crearProducto('Viejo', { categoriaId: ropa });
      // Los inactivos también cuentan.
      await prisma.producto.update({
        where: { id: viejo.id },
        data: { activo: false },
      });
      const eliminar = () => pedir('delete', `/categorias/${ropa}`);
      const mover = (destinoId: string) =>
        pedir('post', `/categorias/${ropa}/mover-productos`).send({
          destinoId,
        });

      const res = await eliminar().expect(409);
      expect(res.body.message).toContain('tiene 2 productos y 1 subcategoría');
      await mover(ropa).expect(400);
      await mover(NO_EXISTE).expect(409);
      expect((await mover(otros).expect(200)).body).toEqual({ movidos: 2 });
      expect(await productosDe(otros)).toEqual(['Campera']);
      await eliminar().expect(409);
      await editar(remeras, { categoriaPadreId: otros }).expect(200);
      await eliminar().expect(204);
    });
  });

  describe('productos', () => {
    it('el alta guarda la categoría, también con variantes', async () => {
      const ropa = await crear('Ropa');
      const remeras = await crear('Remeras', ropa);
      const remera = await crearProducto('Remera', {
        ...REMERA,
        categoriaId: remeras,
      });
      expect(remera.categoriaId).toBe(remeras);
      // Cuenta como un solo producto.
      expect((await listar())[0].subcategorias[0].productos).toBe(1);
      const sin = await crearProducto('Suelto', { categoriaId: '' });
      expect(sin.categoriaId).toBeNull();

      const res = await pedir('get', '/productos').expect(200);
      expect(res.body.productos).toMatchObject([
        {
          nombre: 'Remera',
          categoria: { nombre: 'Remeras', categoriaPadre: { nombre: 'Ropa' } },
        },
        { nombre: 'Suelto', categoria: null },
      ]);
    });

    it('rechaza una categoría que no existe', async () => {
      const datos = { nombre: 'X', unidadMedida: 'UNIDAD', precioVenta: 1 };
      const res = await pedir('post', '/productos')
        .send({ ...datos, categoriaId: NO_EXISTE })
        .expect(409);
      expect(res.body.message).toContain('ya no existe');
      await pedir('post', '/productos')
        .send({ ...datos, categoriaId: 'ropa' })
        .expect(400);
    });

    it('el filtro de una principal incluye sus subcategorías', async () => {
      const ropa = await crear('Ropa');
      const remeras = await crear('Remeras', ropa);
      const calzado = await crear('Calzado');
      await crearProducto('Campera', { categoriaId: ropa });
      await crearProducto('Remera', { ...REMERA, categoriaId: remeras });
      await crearProducto('Zapato', { categoriaId: calzado });
      await crearProducto('Suelto');
      expect(await productosDe(ropa)).toEqual(['Campera', 'Remera']);
      expect(await productosDe(remeras)).toEqual(['Remera']);
      expect(await productosDe('')).toHaveLength(4);
      expect(await productosDe(NO_EXISTE)).toEqual([]);
      await pedir('get', '/productos').query({ categoria: 'x' }).expect(400);
    });
  });

  describe('permisos', () => {
    it('las gestiona el Administrador; los demás solo las consultan', async () => {
      const id = await crear('Ropa');
      const administrador = await conRol('ADMINISTRADOR');
      await crear('Calzado', undefined, administrador);
      for (const rol of ['ENCARGADO', 'EMPLEADO'] as const) {
        const token = await conRol(rol);
        expect(await listar(token)).toHaveLength(2);
        const res = await pedir('post', '/categorias', token)
          .send({ nombre: 'Otra' })
          .expect(403);
        expect(res.body.permiso).toBe('categorias.gestionar');
        await pedir('patch', `/categorias/${id}`, token)
          .send({ nombre: 'Otra' })
          .expect(403);
        await pedir('post', `/categorias/${id}/mover-productos`, token)
          .send({ destinoId: NO_EXISTE })
          .expect(403);
        await pedir('delete', `/categorias/${id}`, token).expect(403);
      }
    });
  });

  it('no se ven ni se usan las de otra empresa', async () => {
    const ropa = await crear('Ropa');
    await crearProducto('Campera', { categoriaId: ropa });
    const otro = await registrar('otro');
    await crearEmpresa(otro, 'Kiosco');
    expect(await listar(otro)).toEqual([]);
    expect(await productosDe(ropa, otro)).toEqual([]);
    const propia = await crear('Ropa', undefined, otro);

    await pedir('patch', `/categorias/${ropa}`, otro)
      .send({ nombre: 'X' })
      .expect(404);
    await pedir('delete', `/categorias/${ropa}`, otro).expect(404);
    await pedir('post', `/categorias/${ropa}/mover-productos`, otro)
      .send({ destinoId: propia })
      .expect(404);
    await pedir('post', `/categorias/${propia}/mover-productos`, otro)
      .send({ destinoId: ropa })
      .expect(409);
    await pedir('post', '/categorias', otro)
      .send({ nombre: 'Hija', categoriaPadreId: ropa })
      .expect(409);
    await pedir('post', '/productos', otro)
      .send({
        nombre: 'X',
        unidadMedida: 'UNIDAD',
        precioVenta: 1,
        categoriaId: ropa,
      })
      .expect(409);
  });

  it('deja cada cambio en el registro de actividad', async () => {
    const ropa = await crear('Ropa');
    const remeras = await crear('Remeras', ropa);
    await crearProducto('Lisa', { categoriaId: remeras });
    await editar(remeras, { nombre: 'Musculosas' }).expect(200);
    // Guardar sin cambiar nada no deja registro.
    await editar(remeras, { nombre: 'Musculosas' }).expect(200);
    await pedir('post', `/categorias/${remeras}/mover-productos`)
      .send({ destinoId: ropa })
      .expect(200);
    await pedir('delete', `/categorias/${remeras}`).expect(204);
    const registros = await prisma.auditoria.findMany({
      where: { negocioId, entidadId: remeras },
      orderBy: { creadoEn: 'asc' },
      select: { accion: true, entidad: true, cambios: true },
    });
    expect(registros).toEqual([
      {
        accion: 'categoria.crear',
        entidad: 'Ropa › Remeras',
        cambios: [
          { campo: 'nombre', antes: null, despues: 'Remeras' },
          { campo: 'categoriaPadre', antes: null, despues: 'Ropa' },
        ],
      },
      {
        accion: 'categoria.editar',
        entidad: 'Ropa › Remeras',
        cambios: [{ campo: 'nombre', antes: 'Remeras', despues: 'Musculosas' }],
      },
      {
        accion: 'categoria.mover_productos',
        entidad: 'Ropa › Musculosas',
        cambios: [
          {
            campo: 'categoria',
            antes: 'Ropa › Musculosas',
            despues: 'Ropa',
          },
          { campo: 'productosMovidos', antes: null, despues: 1 },
        ],
      },
      {
        accion: 'categoria.eliminar',
        entidad: 'Ropa › Musculosas',
        cambios: [
          { campo: 'nombre', antes: 'Musculosas', despues: null },
          { campo: 'categoriaPadre', antes: 'Ropa', despues: null },
        ],
      },
    ]);
    const alta = await prisma.auditoria.findFirstOrThrow({
      where: { negocioId, accion: 'producto.crear' },
      select: { cambios: true },
    });
    expect(alta.cambios).toContainEqual({
      campo: 'categoria',
      antes: null,
      despues: 'Ropa › Remeras',
    });
  });

  it.each([
    [{ nombre: '  ' }, 'El nombre de la categoría es obligatorio'],
    [{ nombre: 'x'.repeat(61) }, 'no puede superar los 60 caracteres'],
    [{ nombre: 'A', categoriaPadreId: 'x' }, 'Elegí una categoría de la lista'],
  ])('rechaza %j', async (datos, mensaje) => {
    const res = await pedir('post', '/categorias').send(datos).expect(400);
    expect(res.body.message.join()).toContain(mensaje);
  });
});
