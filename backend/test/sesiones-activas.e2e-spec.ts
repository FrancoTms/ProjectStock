import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { describirDispositivo } from './../src/auth/dispositivo.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { borrarUsuarios } from './borrar-usuarios.js';

const CHROME_WINDOWS =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
const SAFARI_IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1';

type Sesion = {
  id: string;
  dispositivo: string | null;
  creadoEn: string;
  ultimaActividad: string;
  esActual: boolean;
};

describe('Sesiones activas (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const ANA = 'ana@sesiones-activas-e2e.test';
  const BETO = 'beto@sesiones-activas-e2e.test';
  const password = 'Segura123';

  const ingresar = async (
    email = ANA,
    userAgent = CHROME_WINDOWS,
  ): Promise<string> => {
    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('User-Agent', userAgent)
      .send({ email, password })
      .expect(200);
    return res.body.token;
  };
  const pedir = (
    metodo: 'get' | 'delete' | 'post',
    ruta: string,
    token: string,
  ) =>
    request(app.getHttpServer())
      [metodo](`/api/auth/${ruta}`)
      .set('Authorization', `Bearer ${token}`);
  const listar = async (token: string): Promise<Sesion[]> =>
    (await pedir('get', 'sesiones', token).expect(200)).body;
  const idActual = async (token: string) =>
    (await listar(token)).find((sesion) => sesion.esActual)!.id;
  const limpiar = () => borrarUsuarios(prisma, { email: { in: [ANA, BETO] } });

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
  });

  beforeEach(async () => {
    await limpiar();
    for (const email of [ANA, BETO]) {
      await request(app.getHttpServer())
        .post('/api/auth/registro')
        .send({ nombre: 'Prueba', email, password })
        .expect(201);
    }
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  it('muestra dispositivo, inicio, última actividad y cuál es la actual', async () => {
    const compu = await ingresar();
    const celular = await ingresar(ANA, SAFARI_IPHONE);
    await ingresar(BETO);

    const desdeLaCompu = await listar(compu);
    // Solo las de Ana, con la actual primero aunque sea la más vieja.
    expect(desdeLaCompu).toEqual([
      {
        id: expect.any(String),
        dispositivo: 'Chrome en Windows',
        creadoEn: expect.any(String),
        ultimaActividad: expect.any(String),
        esActual: true,
      },
      expect.objectContaining({
        dispositivo: 'Safari en iPhone',
        esActual: false,
      }),
    ]);

    const [actual] = await listar(celular);
    expect(actual).toMatchObject({
      id: desdeLaCompu[1].id,
      esActual: true,
    });
  });

  it('el uso actualiza la última actividad, no la fecha de inicio', async () => {
    const token = await ingresar();
    const id = await idActual(token);
    const haceDosHoras = new Date(Date.now() - 2 * 3_600_000);
    await prisma.sesion.update({
      where: { id },
      data: {
        creadoEn: haceDosHoras,
        ultimaActividad: haceDosHoras,
        expiraEn: new Date(Date.now() + 60_000),
      },
    });

    const [sesion] = await listar(token);

    expect(new Date(sesion.creadoEn)).toEqual(haceDosHoras);
    expect(Date.now() - Date.parse(sesion.ultimaActividad)).toBeLessThan(
      60_000,
    );
  });

  it('no muestra las sesiones vencidas', async () => {
    const vencida = await idActual(await ingresar());
    const token = await ingresar();
    await prisma.sesion.update({
      where: { id: vencida },
      data: { expiraEn: new Date(Date.now() - 1000) },
    });

    expect(await listar(token)).toHaveLength(1);
  });

  it('la sesión cerrada pierde el acceso en su siguiente acción', async () => {
    const [compu, celular] = [
      await ingresar(),
      await ingresar(ANA, SAFARI_IPHONE),
    ];
    const id = await idActual(celular);

    await pedir('delete', `sesiones/${id}`, compu).expect(204);

    await pedir('get', 'me', celular).expect(401);
    await pedir('get', 'me', compu).expect(200);
    // Si ya se había cerrado, lo dice.
    await pedir('delete', `sesiones/${id}`, compu).expect(404);
  });

  it('cierra todas las demás de una vez, sin tocar la actual ni otras cuentas', async () => {
    const actual = await ingresar();
    const otras = [await ingresar(), await ingresar(ANA, SAFARI_IPHONE)];
    const deBeto = await ingresar(BETO);

    await pedir('delete', 'sesiones', actual).expect(204);

    for (const token of otras) await pedir('get', 'me', token).expect(401);
    await pedir('get', 'me', deBeto).expect(200);
    expect(await listar(actual)).toHaveLength(1);
  });

  it('no deja cerrar la sesión de otra cuenta ni revela que existe', async () => {
    const [ana, beto] = [await ingresar(), await ingresar(BETO)];

    const ajena = await pedir(
      'delete',
      `sesiones/${await idActual(beto)}`,
      ana,
    ).expect(404);
    const inexistente = await pedir(
      'delete',
      'sesiones/7d9f5a52-0a5e-4c0f-9d0c-0f6f3c1f2b11',
      ana,
    ).expect(404);

    expect(ajena.body).toEqual(inexistente.body);
    await pedir('get', 'me', beto).expect(200);
  });

  it('la cuenta compartida puede estar abierta en varios dispositivos', async () => {
    await prisma.usuario.update({
      where: { email: ANA },
      data: { esCompartida: true },
    });
    const tokens = [
      await ingresar(),
      await ingresar(ANA, SAFARI_IPHONE),
      await ingresar(),
    ];

    for (const token of tokens) {
      expect(await listar(token)).toHaveLength(3);
    }
  });

  it('pide sesión', async () => {
    await request(app.getHttpServer()).get('/api/auth/sesiones').expect(401);
    await request(app.getHttpServer()).delete('/api/auth/sesiones').expect(401);
  });

  it.each([
    [CHROME_WINDOWS, 'Chrome en Windows'],
    [SAFARI_IPHONE, 'Safari en iPhone'],
    [`${CHROME_WINDOWS} Edg/143.0.0.0`, 'Edge en Windows'],
    [`${CHROME_WINDOWS} OPR/125.0.0.0`, 'Opera en Windows'],
    [
      'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36',
      'Chrome en Android',
    ],
    [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0.0.0 Mobile/15E148 Safari/604.1',
      'Chrome en iPhone',
    ],
    [
      'Mozilla/5.0 (X11; Linux x86_64; rv:145.0) Gecko/20100101 Firefox/145.0',
      'Firefox en Linux',
    ],
    [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Safari/605.1.15',
      'Safari en Mac',
    ],
    ['PostmanRuntime/7.49.0', null],
    [undefined, null],
  ])('describe el dispositivo de %s', (userAgent, esperado) => {
    expect(describirDispositivo(userAgent)).toBe(esperado);
  });
});
