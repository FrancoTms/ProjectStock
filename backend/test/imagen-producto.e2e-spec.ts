import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import sharp from 'sharp';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import type { ClaveRol } from './../src/permisos/catalogo.js';
import { cargarPlanes } from './../src/planes/cargar-planes.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { borrarEmpresas } from './borrar-empresas.js';
import { borrarUsuarios } from './borrar-usuarios.js';
import { verificarCorreo } from './verificar-correo.js';

const MB = 1024 * 1024;

describe('Imagen de producto (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let carpeta: string;

  const DOMINIO = '@imagen-producto-e2e.test';
  const SUFIJO = ' imagen-producto-e2e';
  const NO_EXISTE = '00000000-0000-4000-8000-000000000000';
  const password = 'Segura123';

  let dueno: string;
  let negocioId: string;

  const servidor = () => request(app.getHttpServer());
  const pedir = (
    metodo: 'get' | 'post' | 'put' | 'patch' | 'delete',
    ruta: string,
    token = dueno,
  ) =>
    servidor()[metodo](`/api${ruta}`).set('Authorization', `Bearer ${token}`);

  const BASE = { unidadMedida: 'UNIDAD', precioVenta: 100 };
  const crear = async (nombre: string, datos: object = {}) =>
    (
      await pedir('post', '/productos')
        .send({ ...BASE, nombre, ...datos })
        .expect(201)
    ).body as { id: string; variantes: { id: string }[] };
  const lisa = (width = 2000, height = 1000) =>
    sharp({ create: { width, height, channels: 3, background: '#c33' } });
  const subir = (id: string, archivo: Buffer, token = dueno) =>
    pedir('put', `/productos/${id}/imagen`, token).attach(
      'imagen',
      archivo,
      'foto.jpg',
    );
  const ver = (id: string, tamano?: string, token = dueno) =>
    pedir('get', `/productos/${id}/imagen`, token)
      .query(tamano ? { tamano } : {})
      .buffer(true)
      .parse((r, listo) => {
        const partes: Buffer[] = [];
        r.on('data', (parte: Buffer) => partes.push(parte));
        r.on('end', () => listo(null, Buffer.concat(partes)));
      });
  const imagenDe = async (id: string) =>
    (await pedir('get', `/productos/${id}/detalle`).expect(200)).body.imagen as
      string | null;
  // Los archivos que hay guardados de la empresa.
  const archivos = () =>
    readdir(path.join(carpeta, 'productos', negocioId)).catch(() => []);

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
    carpeta = await mkdtemp(path.join(tmpdir(), 'imagenes-e2e-'));
    process.env.ARCHIVOS_DIR = carpeta;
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
    delete process.env.ARCHIVOS_DIR;
    await rm(carpeta, { recursive: true });
  });

  it('se ve en el listado, en el detalle y al editar', async () => {
    const { id } = await crear('Remera');
    expect(await imagenDe(id)).toBeNull();
    await ver(id).expect(404);

    const { body } = await subir(id, await lisa().jpeg().toBuffer()).expect(
      200,
    );
    expect(body.imagen).toEqual(expect.any(String));
    expect(await imagenDe(id)).toBe(body.imagen);
    const listado = await pedir('get', '/productos').expect(200);
    expect(
      (listado.body.productos as { id: string }[]).find((p) => p.id === id),
    ).toMatchObject({ imagen: body.imagen });
    const editable = await pedir('get', `/productos/${id}`).expect(200);
    expect(editable.body.imagen).toBe(body.imagen);

    const grande = await ver(id).expect(200);
    expect(grande.headers['content-type']).toBe('image/webp');
    expect(await sharp(grande.body as Buffer).metadata()).toMatchObject({
      format: 'webp',
      width: 1200,
      height: 600,
    });
    const miniatura = await ver(id, 'miniatura').expect(200);
    expect(await sharp(miniatura.body as Buffer).metadata()).toMatchObject({
      width: 160,
      height: 80,
    });
    await ver(id, 'original').expect(400);
  });

  it('acepta JPG, PNG y WebP, y no agranda una chica', async () => {
    const { id } = await crear('Formatos');
    for (const formato of ['jpeg', 'png', 'webp'] as const) {
      await subir(id, await lisa(90, 60).toFormat(formato).toBuffer()).expect(
        200,
      );
      const { body } = await ver(id).expect(200);
      expect(await sharp(body as Buffer).metadata()).toMatchObject({
        width: 90,
        height: 60,
      });
    }
  });

  it('la endereza y le saca los datos de la cámara', async () => {
    const { id } = await crear('De costado');
    const foto = await lisa(400, 200)
      .withExif({ IFD0: { Copyright: 'privado' } })
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();
    expect((await sharp(foto).metadata()).exif).toBeDefined();
    await subir(id, foto).expect(200);
    const { body } = await ver(id).expect(200);
    const datos = await sharp(body as Buffer).metadata();
    expect(datos).toMatchObject({ width: 200, height: 400 });
    expect(datos.exif).toBeUndefined();
  });

  it('si el archivo no es válido, lo informa y conserva la que tenía', async () => {
    const { id } = await crear('Con foto');
    const jpg = await lisa().jpeg().toBuffer();
    const { body } = await subir(id, jpg).expect(200);
    const antes = await archivos();

    // El nombre dice imagen, el contenido no.
    const falsa = await subir(id, Buffer.from('<script>1</script>')).expect(
      400,
    );
    expect(falsa.body.message).toBe('La imagen tiene que ser JPG, PNG o WebP');
    const gif = await subir(id, await lisa(20, 20).gif().toBuffer()).expect(
      400,
    );
    expect(gif.body.message).toBe('La imagen tiene que ser JPG, PNG o WebP');
    // Empieza como una imagen, pero está cortada.
    const rota = await subir(id, jpg.subarray(0, 300)).expect(400);
    expect(rota.body.message).toContain('No pudimos leer la imagen');
    const nada = await pedir('put', `/productos/${id}/imagen`).expect(400);
    expect(nada.body.message).toBe('Elegí una imagen');

    expect(await imagenDe(id)).toBe(body.imagen);
    expect(await archivos()).toEqual(antes);
  });

  it('acepta hasta 5 MB', async () => {
    const { id } = await crear('Pesada');
    const png = await lisa(50, 50).png().toBuffer();
    const de = (bytes: number) =>
      Buffer.concat([png, Buffer.alloc(bytes - png.length)]);
    const res = await subir(id, de(5 * MB + 1)).expect(413);
    expect(res.body.message).toBe('La imagen no puede pesar más de 5 MB');
    expect(await imagenDe(id)).toBeNull();
    await subir(id, de(5 * MB)).expect(200);
  });

  it('no procesa una imagen con demasiada resolución', async () => {
    const { id } = await crear('Enorme');
    const enorme = await lisa(10_100, 10_000)
      .png({ compressionLevel: 9 })
      .toBuffer();
    expect(enorme.length).toBeLessThan(5 * MB);
    const res = await subir(id, enorme).expect(400);
    expect(res.body.message).toContain('demasiada resolución');
    expect(await imagenDe(id)).toBeNull();
  });

  it('se reemplaza y se quita sin dejar archivos sueltos', async () => {
    const { id } = await crear('Cambia');
    const otros = (await archivos()).length;
    const primera = await subir(id, await lisa().jpeg().toBuffer()).expect(200);
    const segunda = await subir(
      id,
      await lisa(300, 300).png().toBuffer(),
    ).expect(200);
    expect(segunda.body.imagen).not.toBe(primera.body.imagen);
    expect(await archivos()).toHaveLength(otros + 2);
    const { body } = await ver(id).expect(200);
    expect((await sharp(body as Buffer).metadata()).width).toBe(300);

    await pedir('delete', `/productos/${id}/imagen`).expect(204);
    expect(await imagenDe(id)).toBeNull();
    expect(await archivos()).toHaveLength(otros);
    await ver(id).expect(404);
    // Quitarla de nuevo no falla ni deja otro registro.
    await pedir('delete', `/productos/${id}/imagen`).expect(204);

    const registros = await prisma.auditoria.findMany({
      where: { negocioId, entidadId: id, accion: { contains: 'imagen' } },
      select: { accion: true },
    });
    expect(registros.map((r) => r.accion).toSorted()).toEqual([
      'producto.cambiar_imagen',
      'producto.cambiar_imagen',
      'producto.quitar_imagen',
    ]);
  });

  it('con varias a la vez queda una sola', async () => {
    const { id } = await crear('A la vez');
    const otros = (await archivos()).length;
    const jpg = await lisa(300, 300).jpeg().toBuffer();
    const respuestas = await Promise.all([1, 2, 3].map(() => subir(id, jpg)));
    expect(respuestas.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(await archivos()).toHaveLength(otros + 2);
    await ver(id).expect(200);
  });

  it('no interrumpe a quien está editando el producto', async () => {
    const { id } = await crear('Editándose');
    const { body } = await pedir('get', `/productos/${id}`).expect(200);
    const subida = await subir(id, await lisa().jpeg().toBuffer()).expect(200);
    await pedir('patch', `/productos/${id}`)
      .send({
        ...BASE,
        nombre: 'Editado',
        actualizadoEn: (body as { actualizadoEn: string }).actualizadoEn,
      })
      .expect(200);
    expect(await imagenDe(id)).toBe(subida.body.imagen);
  });

  it('con variantes, va en el producto que las agrupa', async () => {
    const { id, variantes } = await crear('Zapatilla', {
      variantes: {
        atributos: ['Talle'],
        combinaciones: [{ valores: ['40'] }, { valores: ['41'] }],
      },
    });
    const jpg = await lisa().jpeg().toBuffer();
    await subir(id, jpg).expect(200);
    await subir(variantes[0].id, jpg).expect(404);
  });

  it('la cambia solo quien puede editar productos; los demás la ven', async () => {
    const { id } = await crear('Permisos');
    const jpg = await lisa().jpeg().toBuffer();
    await subir(id, jpg).expect(200);
    const empleado = await conRol('EMPLEADO');
    await ver(id, 'miniatura', empleado).expect(200);
    await subir(id, jpg, empleado).expect(403);
    await pedir('delete', `/productos/${id}/imagen`, empleado).expect(403);
  });

  it('cada empresa ve solo las suyas', async () => {
    const { id } = await crear('Ajena');
    const jpg = await lisa().jpeg().toBuffer();
    await subir(id, jpg).expect(200);
    const antes = await archivos();
    const otro = await registrar('otro');
    await crearEmpresa(otro, 'Otra');
    await ver(id, undefined, otro).expect(404);
    await subir(id, jpg, otro).expect(404);
    await pedir('delete', `/productos/${id}/imagen`, otro).expect(404);
    await subir(NO_EXISTE, jpg).expect(404);
    await subir('no-es-un-id', jpg).expect(404);
    expect(await archivos()).toEqual(antes);
  });
});
