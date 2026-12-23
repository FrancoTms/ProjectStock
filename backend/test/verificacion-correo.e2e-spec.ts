import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { type Correo, CorreoService } from './../src/correo/correo.service.js';
import { cargarPlanes } from './../src/planes/cargar-planes.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { borrarEmpresas } from './borrar-empresas.js';
import { borrarUsuarios } from './borrar-usuarios.js';

describe('Verificación de correo (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let sesion: string;

  const DOMINIO = '@verificacion-e2e.test';
  const email = `ana${DOMINIO}`;
  const nuevoEmail = `ana.nueva${DOMINIO}`;
  const password = 'Segura123';
  const NOMBRE = 'Kiosco verificacion-e2e';
  const enviar = vi.fn<(correo: Correo) => Promise<void>>();

  const post = (ruta: string, datos: object = {}, token?: string) => {
    const pedido = request(app.getHttpServer()).post(`/api/${ruta}`);
    if (token) void pedido.set('Authorization', `Bearer ${token}`);
    return pedido.send(datos);
  };
  const verificar = (token: string) => post('auth/verificacion', { token });
  const reenviar = () => post('auth/verificacion/reenvio', {}, sesion);
  const crearEmpresa = () =>
    post('empresas', { nombre: NOMBRE, plan: 'BASICO' }, sesion);
  const cambiarCorreo = (correo: string) =>
    request(app.getHttpServer())
      .patch('/api/perfil')
      .set('Authorization', `Bearer ${sesion}`)
      .send({ email: correo })
      .expect(200);
  const verificado = async () => {
    const { body } = await request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${sesion}`)
      .expect(200);
    return body.emailVerificado as boolean;
  };
  const tokenDe = ({ texto }: Correo) => /\/verificar#(\S+)/.exec(texto)![1];
  const ultimoToken = () => tokenDe(enviar.mock.lastCall![0]);
  const envios = () =>
    prisma.verificacionCorreo.count({
      where: { usuario: { email: { endsWith: DOMINIO } } },
    });
  // Como si los envíos hechos hasta ahora fueran de hace unos minutos u horas.
  const adelantar = async (minutos: number) => {
    for (const fila of await prisma.verificacionCorreo.findMany({
      where: { usuario: { email: { endsWith: DOMINIO } } },
    })) {
      const antes = (fecha: Date) =>
        new Date(fecha.getTime() - minutos * 60_000);
      await prisma.verificacionCorreo.update({
        where: { id: fila.id },
        data: {
          creadoEn: antes(fila.creadoEn),
          expiraEn: antes(fila.expiraEn),
        },
      });
    }
  };
  const limpiar = async () => {
    await borrarUsuarios(prisma, { email: { endsWith: DOMINIO } });
    await borrarEmpresas(prisma, { nombre: NOMBRE });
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
    enviar.mockReset();
    enviar.mockResolvedValue();
    await limpiar();
    await post('auth/registro', { nombre: 'Ana', email, password }).expect(201);
    const res = await post('auth/login', { email, password }).expect(200);
    sesion = res.body.token;
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  it('al registrarse envía un enlace que vence en 24 horas y guarda solo su hash', async () => {
    expect(enviar).toHaveBeenCalledTimes(1);
    expect(enviar.mock.calls[0][0].para).toBe(email);
    const fila = await prisma.verificacionCorreo.findFirstOrThrow({
      where: { usuario: { email } },
    });
    expect(fila.tokenHash).not.toContain(ultimoToken());
    const horas = (fila.expiraEn.getTime() - Date.now()) / 3_600_000;
    expect(horas).toBeGreaterThan(23.9);
    expect(horas).toBeLessThanOrEqual(24);
  });

  it('si falla el correo la cuenta se crea igual', async () => {
    enviar.mockRejectedValue(new Error('SMTP caído'));
    await post('auth/registro', {
      nombre: 'Beto',
      email: `beto${DOMINIO}`,
      password,
    }).expect(201);
  });

  it('sin verificar puede ingresar, pero no crear una empresa', async () => {
    expect(await verificado()).toBe(false);
    const res = await crearEmpresa().expect(403);
    expect(res.body.codigo).toBe('CORREO_SIN_VERIFICAR');
    expect(await prisma.negocio.count({ where: { nombre: NOMBRE } })).toBe(0);
  });

  it('con el enlace queda verificado y puede crear su empresa', async () => {
    await verificar(ultimoToken()).expect(204);
    expect(await verificado()).toBe(true);
    await crearEmpresa().expect(201);
  });

  it('abrir el enlace dos veces no da error', async () => {
    await verificar(ultimoToken()).expect(204);
    await verificar(ultimoToken()).expect(204);
  });

  it('rechaza un enlace vencido, inventado o vacío', async () => {
    const token = ultimoToken();
    await adelantar(24 * 60 + 1);
    await verificar(token).expect(410);
    await verificar('inventado').expect(410);
    await verificar('').expect(400);
    expect(await verificado()).toBe(false);
  });

  it('reenvía otro enlace después de un minuto', async () => {
    const res = await reenviar().expect(429);
    expect(res.body.codigo).toBe('LIMITE_REENVIOS');
    expect(res.body.message).toMatch(/Esperá \d+ segundos/);
    expect(enviar).toHaveBeenCalledTimes(1);

    const primero = ultimoToken();
    await adelantar(2);
    await reenviar().expect(204);
    expect(enviar).toHaveBeenCalledTimes(2);
    expect(ultimoToken()).not.toBe(primero);
    await verificar(ultimoToken()).expect(204);
  });

  it('manda como mucho 5 enlaces por día', async () => {
    for (let i = 0; i < 4; i++) {
      await adelantar(2);
      await reenviar().expect(204);
    }
    await adelantar(2);
    const res = await reenviar().expect(429);
    expect(res.body.message).toMatch(/mañana/);
    expect(enviar).toHaveBeenCalledTimes(5);

    await adelantar(24 * 60);
    await reenviar().expect(204);
    expect(await envios()).toBe(1);
  });

  it('con pedidos simultáneos envía uno solo', async () => {
    await adelantar(2);
    const respuestas = await Promise.all([1, 2, 3].map(() => reenviar()));
    const estados = respuestas.map((r) => r.status).sort((a, b) => a - b);
    expect(estados).toEqual([204, 429, 429]);
  });

  it('si el reenvío falla lo informa y no cuenta para el límite', async () => {
    await adelantar(2);
    enviar.mockRejectedValueOnce(new Error('SMTP caído'));
    await reenviar().expect(503);
    expect(await envios()).toBe(1);
    await reenviar().expect(204);
  });

  it('el reenvío pide sesión y un correo sin verificar', async () => {
    await post('auth/verificacion/reenvio').expect(401);
    await verificar(ultimoToken()).expect(204);
    await reenviar().expect(409);
  });

  it('al cambiar el correo hay que verificar el nuevo', async () => {
    const anterior = ultimoToken();
    await verificar(anterior).expect(204);

    await cambiarCorreo(nuevoEmail);
    await vi.waitFor(() => expect(enviar).toHaveBeenCalledTimes(2));
    expect(enviar.mock.lastCall![0].para).toBe(nuevoEmail);
    expect(await verificado()).toBe(false);
    await verificar(anterior).expect(410);
    await verificar(ultimoToken()).expect(204);
    expect(await verificado()).toBe(true);
  });

  it('guardar el perfil con el mismo correo no lo vuelve a pedir', async () => {
    await verificar(ultimoToken()).expect(204);
    await cambiarCorreo(email);
    expect(await verificado()).toBe(true);
    expect(enviar).toHaveBeenCalledTimes(1);
  });
});
