import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { compare } from 'bcrypt';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { borrarUsuarios } from './borrar-usuarios.js';

describe('Registro de usuario (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@registro-e2e.test';
  const datos = {
    nombre: 'Ana Pérez',
    email: `ana${DOMINIO}`,
    password: 'Segura123',
  };

  const limpiar = () =>
    borrarUsuarios(prisma, { email: { endsWith: DOMINIO } });
  const registrar = (body: object) =>
    request(app.getHttpServer()).post('/api/auth/registro').send(body);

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

  beforeEach(limpiar);

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  it('crea la cuenta sin negocio y guarda la contraseña con hash', async () => {
    const res = await registrar(datos).expect(201);

    expect(res.body).toEqual({
      id: expect.any(String),
      nombre: datos.nombre,
      email: datos.email,
      creadoEn: expect.any(String),
    });

    const usuario = await prisma.usuario.findUniqueOrThrow({
      where: { email: datos.email },
    });
    expect(usuario.negocioId).toBeNull();
    expect(usuario.rolId).toBeNull();
    expect(usuario.passwordHash).not.toBe(datos.password);
    expect(await compare(datos.password, usuario.passwordHash)).toBe(true);
  });

  it('rechaza un correo ya registrado, aunque cambien mayúsculas o espacios', async () => {
    await registrar(datos).expect(201);

    const res = await registrar({
      ...datos,
      email: `  ANA${DOMINIO.toUpperCase()} `,
    }).expect(409);

    expect(res.body.message).toBe('Ya existe una cuenta con ese correo');
  });

  it('con dos registros simultáneos crea una sola cuenta', async () => {
    const respuestas = await Promise.all([registrar(datos), registrar(datos)]);

    expect(respuestas.map((r) => r.status)).toEqual(
      expect.arrayContaining([201, 409]),
    );
  });

  it.each([
    ['nombre vacío', { nombre: '   ' }, 'El nombre es obligatorio'],
    ['correo inválido', { email: 'ana@' }, 'El correo no es válido'],
    ['contraseña corta', { password: 'Abc123' }, 'al menos 8 caracteres'],
    ['contraseña sin mayúscula', { password: 'segura123' }, 'una mayúscula'],
    ['contraseña sin número', { password: 'SeguraSegura' }, 'un número'],
    [
      'contraseña de más de 72 bytes',
      { password: `Segura1${'ñ'.repeat(40)}` },
      'demasiado larga',
    ],
    ['campos no permitidos', { rolId: 'x' }, 'rolId'],
  ])('rechaza %s y no crea la cuenta', async (_caso, cambio, mensaje) => {
    const res = await registrar({ ...datos, ...cambio }).expect(400);

    expect(res.body.message.join(' ')).toContain(mensaje);
    expect(
      await prisma.usuario.count({ where: { email: { endsWith: DOMINIO } } }),
    ).toBe(0);
  });

  it('informa todos los campos obligatorios que faltan', async () => {
    const res = await registrar({}).expect(400);

    const mensajes = res.body.message.join(' ');
    expect(mensajes).toContain('El nombre es obligatorio');
    expect(mensajes).toContain('El correo no es válido');
    expect(mensajes).toContain('La contraseña es obligatoria');
  });
});
