import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { hash } from 'bcrypt';
import { strFromU8, unzipSync } from 'fflate';
import { readSheet } from 'read-excel-file/universal-single-thread';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { EnvioAvisosService } from './../src/avisos/envio-avisos.service.js';
import { type Correo, CorreoService } from './../src/correo/correo.service.js';
import { reversibleHasta } from './../src/empresas/baja/plazo.js';
import { cargarPlanes } from './../src/planes/cargar-planes.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { borrarEmpresas } from './borrar-empresas.js';
import { borrarUsuarios } from './borrar-usuarios.js';
import { verificarCorreo } from './verificar-correo.js';

type Metodo = 'get' | 'post' | 'patch' | 'delete';
type Cuenta = { id: string; email: string; token: string };

const DIA = 86_400_000;

describe('Baja de la empresa (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const enviar = vi.fn<(correo: Correo) => Promise<void>>();

  const DOMINIO = '@baja-empresa-e2e.test';
  const SUFIJO = ' baja-empresa-e2e';
  const EMPRESA = `Kiosco${SUFIJO}`;
  const ZONA = 'America/Argentina/Buenos_Aires';
  const password = 'Segura123';

  let dueno: Cuenta;
  let negocioId: string;
  let panel: string;

  const pedir = (token: string, metodo: Metodo, url: string, datos?: object) =>
    request(app.getHttpServer())
      [metodo](`/api/${url}`)
      .set('Authorization', `Bearer ${token}`)
      .send(datos);
  const login = (email: string) =>
    request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email, password });
  const ingresar = async (email: string) =>
    (await login(email).expect(200)).body.token as string;
  const crearDueno = async (nombre: string, empresa: string) => {
    const email = `${nombre.toLowerCase()}${DOMINIO}`;
    await request(app.getHttpServer())
      .post('/api/auth/registro')
      .send({ nombre, email, password })
      .expect(201);
    await verificarCorreo(prisma, email);
    const token = await ingresar(email);
    const { id } = await prisma.usuario.findUniqueOrThrow({ where: { email } });
    const res = await pedir(token, 'post', 'empresas', {
      nombre: empresa,
      plan: 'BASICO',
    }).expect(201);
    const negocio = res.body.id as string;
    await prisma.suscripcion.update({
      where: { negocioId: negocio },
      data: { plan: { connect: { codigo: 'COMPLETO' } } },
    });
    return { id, email, token, negocio };
  };
  const crearAdministrador = async (nombre: string): Promise<Cuenta> => {
    const email = `${nombre.toLowerCase()}${DOMINIO}`;
    const rol = await prisma.rol.findFirstOrThrow({
      where: { negocioId, clave: 'ADMINISTRADOR' },
    });
    const res = await pedir(dueno.token, 'post', 'usuarios', {
      nombre,
      email,
      password,
      rolId: rol.id,
    }).expect(201);
    const id = res.body.id as string;
    await prisma.usuario.update({
      where: { id },
      data: { passwordInicial: false },
    });
    return { id, email, token: await ingresar(email) };
  };
  const darDeBaja = (
    de: Cuenta = dueno,
    datos: object = { nombre: EMPRESA, password },
  ) => pedir(de.token, 'post', 'empresas/actual/baja', datos);
  const revertir = (id = negocioId) =>
    pedir(panel, 'delete', `plataforma/empresas/${id}/baja`);
  const empresa = () =>
    prisma.negocio.findUniqueOrThrow({
      where: { id: negocioId },
      select: { estado: true, bajaEn: true },
    });
  const crearProducto = async (datos: object, token = dueno.token) =>
    (
      await pedir(token, 'post', 'productos', {
        unidadMedida: 'UNIDAD',
        precioVenta: 100,
        ...datos,
      }).expect(201)
    ).body.id as string;
  const cargarStock = (
    productoId: string,
    sucursalId: string,
    cantidad: number,
  ) =>
    pedir(dueno.token, 'post', 'stock/carga-inicial', {
      sucursalId,
      productos: [{ productoId, cantidad }],
    }).expect(204);
  const exportar = (formato: string, token = dueno.token) =>
    pedir(token, 'get', `empresas/actual/exportacion?formato=${formato}`)
      .buffer(true)
      .parse((res, listo) => {
        const partes: Buffer[] = [];
        res.on('data', (parte: Buffer) => partes.push(parte));
        res.on('end', () => listo(null, Buffer.concat(partes)));
      });
  const limpiar = async () => {
    await borrarUsuarios(prisma, { email: { endsWith: DOMINIO } });
    await borrarEmpresas(prisma, { nombre: { endsWith: SUFIJO } });
    await prisma.adminPlataforma.deleteMany({
      where: { email: { endsWith: DOMINIO } },
    });
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(CorreoService)
      .useValue({ enviar })
      .compile();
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
    enviar.mockReset().mockResolvedValue();
    await limpiar();
    await prisma.adminPlataforma.create({
      data: {
        email: `admin${DOMINIO}`,
        nombre: 'Equipo StockAI',
        passwordHash: await hash(password, 12),
      },
    });
    panel = (
      await request(app.getHttpServer())
        .post('/api/plataforma/auth/login')
        .send({ email: `admin${DOMINIO}`, password })
        .expect(200)
    ).body.token as string;
    const { negocio, ...cuenta } = await crearDueno('Ana', EMPRESA);
    dueno = cuenta;
    negocioId = negocio;
    enviar.mockClear(); // el de verificación del registro
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  describe('dar de baja', () => {
    it('la empresa pasa a Baja y nadie puede ingresar', async () => {
      const beto = await crearAdministrador('Beto');
      await darDeBaja().expect(204);

      const { estado, bajaEn } = await empresa();
      expect(estado).toBe('BAJA');
      expect(Date.now() - bajaEn!.getTime()).toBeLessThan(60_000);
      for (const { email } of [dueno, beto]) {
        const res = await login(email).expect(403);
        expect(res.body.codigo).toBe('EMPRESA_DE_BAJA');
      }
    });

    it('con la sesión ya abierta no se puede usar nada, y se ve hasta cuándo se revierte', async () => {
      const beto = await crearAdministrador('Beto');
      await darDeBaja().expect(204);
      const { bajaEn } = await empresa();

      for (const { token } of [dueno, beto]) {
        for (const url of ['productos', 'empresas/actual/exportacion']) {
          const res = await pedir(token, 'get', url).expect(403);
          expect(res.body.codigo).toBe('EMPRESA_DE_BAJA');
        }
        const yo = await pedir(token, 'get', 'auth/me').expect(200);
        expect(yo.body).toMatchObject({
          estadoEmpresa: 'BAJA',
          bajaReversibleHasta: reversibleHasta(bajaEn!, ZONA),
        });
      }
    });

    it('una contraseña incorrecta no revela nada más: se rechaza y no cambia nada', async () => {
      const res = await darDeBaja(dueno, {
        nombre: 'Otra',
        password: 'Incorrecta1',
      }).expect(400);
      expect(res.body.message).toBe('La contraseña actual no es correcta');
      expect((await empresa()).estado).toBe('ACTIVO');
    });

    it('pide el nombre exacto, sin contar los espacios de los costados', async () => {
      for (const nombre of ['Kiosco', EMPRESA.toUpperCase()]) {
        await darDeBaja(dueno, { nombre, password }).expect(400);
      }
      await darDeBaja(dueno, { nombre: '  ', password }).expect(400);
      await darDeBaja(dueno, { nombre: EMPRESA }).expect(400);
      expect((await empresa()).estado).toBe('ACTIVO');
      await darDeBaja(dueno, { nombre: ` ${EMPRESA} `, password }).expect(204);
    });

    it('solo el Dueño puede darla de baja y descargar todo', async () => {
      const beto = await crearAdministrador('Beto');
      await darDeBaja(beto).expect(403);
      await exportar('xlsx', beto.token).expect(403);
      expect((await empresa()).estado).toBe('ACTIVO');
    });

    it('si se pide dos veces a la vez, se hace una sola', async () => {
      const respuestas = await Promise.all([darDeBaja(), darDeBaja()]);
      expect(respuestas.map((r) => r.status).sort()).not.toEqual([204, 204]);
      expect(respuestas.some((r) => r.status === 204)).toBe(true);
      expect(
        await prisma.eventoEmpresa.count({
          where: { negocioId, tipo: 'BAJA' },
        }),
      ).toBe(1);
    });

    it('también con el plan vencido, en modo consulta', async () => {
      await prisma.suscripcion.update({
        where: { negocioId },
        data: { venceEn: new Date(Date.now() - 30 * DIA) },
      });
      await exportar('csv').expect(200);
      await darDeBaja().expect(204);
    });

    it('no afecta a las demás empresas', async () => {
      const otra = await crearDueno('Olga', `Otra${SUFIJO}`);
      await darDeBaja().expect(204);
      await pedir(otra.token, 'get', 'productos').expect(200);
      await login(otra.email).expect(200);
    });

    it('queda registrada y al Dueño le llega un correo con el plazo', async () => {
      await darDeBaja().expect(204);
      const actividad = await prisma.auditoria.findFirstOrThrow({
        where: { negocioId, accion: 'empresa.dar_de_baja' },
      });
      expect(actividad).toMatchObject({ autor: 'Ana', entidad: EMPRESA });

      await app.get(EnvioAvisosService).enviarPendientes(new Date(), {
        aviso: { negocioId },
      });
      const { bajaEn } = await empresa();
      const [anio, mes, dia] = reversibleHasta(bajaEn!, ZONA).split('-');
      expect(enviar).toHaveBeenCalledTimes(1);
      const [correo] = enviar.mock.calls[0];
      expect(correo.para).toBe(dueno.email);
      expect(correo.texto).toContain(`hasta el ${dia}/${mes}/${anio}`);
      // Ya no puede entrar: no se lo manda a una pantalla.
      expect(correo.texto).not.toContain('Para verlo en StockAI');
    });
  });

  describe('descargar los datos', () => {
    // Un producto activo, uno inactivo y uno de otra sucursal, ya desactivada.
    const preparar = async () => {
      const central = await prisma.sucursal.findFirstOrThrow({
        where: { negocioId, esPrincipal: true },
      });
      const norte = (
        await pedir(dueno.token, 'post', 'sucursales', {
          nombre: 'Norte',
        }).expect(201)
      ).body.id as string;
      const yerba = await crearProducto({ nombre: 'Yerba', sku: 'YER' });
      const mate = await crearProducto({
        nombre: 'Mate; "grande"',
        sku: 'MAT',
      });
      await cargarStock(yerba, central.id, 7);
      await cargarStock(yerba, norte, 5);
      await pedir(dueno.token, 'patch', `productos/${mate}/estado`, {
        activo: false,
      }).expect(200);
      // Con la otra elegida arriba, igual se descarga todo.
      await prisma.usuario.update({
        where: { id: dueno.id },
        data: { sucursalActivaId: central.id },
      });
      await prisma.sucursal.update({
        where: { id: norte },
        data: { activa: false },
      });
      const otra = await crearDueno('Olga', `Otra${SUFIJO}`);
      await crearProducto({ nombre: 'Ajeno', sku: 'AJE' }, otra.token);
    };

    it('en Excel, con una hoja de productos y otra de movimientos', async () => {
      await preparar();
      const res = await exportar('xlsx').expect(200);
      const archivo = res.body as Buffer;
      const productos = await readSheet(archivo, 'Productos y stock');
      const [titulos, ...filas] = productos as unknown as unknown[][];
      const nombres = filas.map((f) => f[titulos.indexOf('Nombre')]);
      expect(nombres).toHaveLength(2);
      expect(nombres).toEqual(
        expect.arrayContaining(['Yerba', 'Mate; "grande"']),
      );
      const mov = (await readSheet(
        archivo,
        'Movimientos',
      )) as unknown as unknown[][];
      const sucursales = mov.slice(1).map((f) => f[mov[0].indexOf('Sucursal')]);
      // También el de la sucursal desactivada.
      expect(sucursales.sort()).toEqual(['Casa central', 'Norte']);
    });

    it('en CSV, un .zip con los dos archivos', async () => {
      await preparar();
      const res = await exportar('csv').expect(200);
      expect(res.headers['content-type']).toContain('application/zip');
      const archivos = unzipSync(new Uint8Array(res.body as Buffer));
      expect(Object.keys(archivos).sort()).toEqual([
        'movimientos.csv',
        'productos-y-stock.csv',
      ]);
      const productos = strFromU8(archivos['productos-y-stock.csv']);
      expect(productos).toContain('Yerba');
      expect(productos).toContain('"Mate; ""grande"""');
      expect(productos).not.toContain('Ajeno');
      const lineas = strFromU8(archivos['movimientos.csv'])
        .trim()
        .split('\r\n');
      expect(lineas).toHaveLength(3);
      // La fecha, con la hora de la empresa.
      const { creadoEn } = await prisma.movimientoStock.findFirstOrThrow({
        where: { negocioId },
        orderBy: { creadoEn: 'desc' },
      });
      const local = new Date(creadoEn.getTime() - 3 * 3_600_000).toISOString();
      expect(lineas[1].split(';')[0]).toBe(
        `${local.slice(8, 10)}/${local.slice(5, 7)}/${local.slice(0, 4)} ${local.slice(11, 16)}`,
      );
    });

    it('sin productos ni movimientos, los archivos van con los títulos', async () => {
      const res = await exportar('csv').expect(200);
      const archivos = unzipSync(new Uint8Array(res.body as Buffer));
      expect(strFromU8(archivos['movimientos.csv'])).toMatch(/Fecha;Producto/);
      await exportar('xlsx').expect(200);
      await exportar('pdf').expect(400);
    });
  });

  describe('revertir', () => {
    it('StockAI la revierte: vuelven a ingresar, con los datos como estaban', async () => {
      const beto = await crearAdministrador('Beto');
      await crearProducto({ nombre: 'Yerba', sku: 'YER' });
      await darDeBaja().expect(204);

      const detalle = await pedir(
        panel,
        'get',
        `plataforma/empresas/${negocioId}`,
      ).expect(200);
      expect(detalle.body).toMatchObject({
        estado: 'BAJA',
        baja: { sePuedeRevertir: true },
      });
      expect(detalle.body.historial[0]).toMatchObject({
        tipo: 'BAJA',
        responsable: 'La empresa',
      });

      const res = await revertir().expect(200);
      expect(res.body).toMatchObject({ estado: 'ACTIVO', baja: null });
      expect(res.body.historial[0]).toMatchObject({
        tipo: 'BAJA_REVERTIDA',
        responsable: 'Equipo StockAI',
      });
      expect(await empresa()).toEqual({ estado: 'ACTIVO', bajaEn: null });

      await ingresar(beto.email);
      const token = await ingresar(dueno.email);
      const lista = await pedir(token, 'get', 'productos').expect(200);
      expect(JSON.stringify(lista.body)).toContain('Yerba');
      // Se puede volver a dar de baja.
      await darDeBaja().expect(204);
    });

    it('vale hasta el último día y después ya no', async () => {
      await darDeBaja().expect(204);
      const hace = (dias: number) =>
        prisma.negocio.update({
          where: { id: negocioId },
          data: { bajaEn: new Date(Date.now() - dias * DIA) },
        });
      await hace(31);
      await revertir().expect(409);
      const detalle = await pedir(
        panel,
        'get',
        `plataforma/empresas/${negocioId}`,
      ).expect(200);
      expect(detalle.body.baja.sePuedeRevertir).toBe(false);
      expect((await empresa()).estado).toBe('BAJA');
      await hace(30);
      await revertir().expect(200);
    });

    it('solo si está de baja, y solo desde el panel', async () => {
      await revertir().expect(409);
      await revertir('00000000-0000-4000-8000-000000000000').expect(404);
      await darDeBaja().expect(204);
      await pedir(
        dueno.token,
        'delete',
        `plataforma/empresas/${negocioId}/baja`,
      ).expect(401);
      // Reactivar es para las suspendidas.
      await pedir(
        panel,
        'delete',
        `plataforma/empresas/${negocioId}/suspension`,
      ).expect(409);
      expect((await empresa()).estado).toBe('BAJA');
    });
  });
});
