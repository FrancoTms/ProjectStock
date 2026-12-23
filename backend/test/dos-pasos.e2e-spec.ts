import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { generate } from 'otplib';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { crearCifrador } from './../src/auth/cifrado.js';
import { hashToken } from './../src/auth/token-enlace.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { borrarUsuarios } from './borrar-usuarios.js';

const segundos = () => Math.floor(Date.now() / 1000);

describe('Verificación en dos pasos (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const ANA = 'ana@dos-pasos-e2e.test';
  const password = 'Segura123';

  const login = (datos: object = {}) =>
    request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: ANA, password, ...datos });
  const ingresar = async (): Promise<string> =>
    (await login().expect(200)).body.token;
  const estado = (token: string) =>
    request(app.getHttpServer())
      .get('/api/auth/dos-pasos')
      .set('Authorization', `Bearer ${token}`);
  const pedir = (ruta: string, token: string, datos: object = {}) =>
    request(app.getHttpServer())
      .post(`/api/auth/dos-pasos/${ruta}`)
      .set('Authorization', `Bearer ${token}`)
      .send(datos);
  const usuario = () =>
    prisma.usuario.findUniqueOrThrow({ where: { email: ANA } });

  // Los códigos ya usados no se repiten: para no esperar 30 segundos entre
  // ingresos, el test pide el del intervalo que necesita.
  const codigo = (secret: string, corrimiento = 0) =>
    generate({ secret, epoch: segundos() + corrimiento });
  const incorrecto = async (secret: string) => {
    const validos = await Promise.all(
      [-60, -30, 0, 30, 60].map((s) => codigo(secret, s)),
    );
    return ['000000', '111111', '222222', '333333', '444444', '555555'].find(
      (c) => !validos.includes(c),
    )!;
  };
  // Deja la cuenta activa, con el código actual todavía sin usar.
  const activar = async () => {
    const token = await ingresar();
    const { secreto } = (await pedir('inicio', token).expect(200)).body;
    const res = await pedir('confirmacion', token, {
      codigo: await codigo(secreto),
    }).expect(200);
    await prisma.usuario.update({
      where: { email: ANA },
      data: { dosPasosUltimo: null },
    });
    return {
      token,
      secreto: secreto as string,
      recuperacion: res.body.codigosRecuperacion as string[],
    };
  };
  const limpiar = () => borrarUsuarios(prisma, { email: ANA });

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
    await request(app.getHttpServer())
      .post('/api/auth/registro')
      .send({ nombre: 'Ana', email: ANA, password })
      .expect(201);
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  it('se activa escaneando el QR y confirmando con un código', async () => {
    const token = await ingresar();
    expect((await estado(token).expect(200)).body).toEqual({
      activadaEn: null,
      codigosRestantes: 0,
    });

    const { secreto, uri } = (await pedir('inicio', token).expect(200)).body;
    const datos = new URL(uri);
    expect(datos.protocol).toBe('otpauth:');
    expect(decodeURIComponent(datos.pathname)).toContain(ANA);
    expect(datos.searchParams.get('secret')).toBe(secreto);
    expect(datos.searchParams.get('issuer')).toBe('StockAI');

    const res = await pedir('confirmacion', token, {
      codigo: await codigo(secreto),
    }).expect(200);

    const codigos: string[] = res.body.codigosRecuperacion;
    expect(new Set(codigos).size).toBe(10);
    for (const c of codigos) expect(c).toMatch(/^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
    expect((await estado(token)).body).toEqual({
      activadaEn: expect.any(String),
      codigosRestantes: 10,
    });
  });

  it('sin confirmar con un código válido no cambia el ingreso', async () => {
    const token = await ingresar();
    await pedir('confirmacion', token, { codigo: '123456' }).expect(400);
    const { secreto } = (await pedir('inicio', token)).body;

    const res = await pedir('confirmacion', token, {
      codigo: await incorrecto(secreto),
    }).expect(400);

    expect(res.body.message).toBe('El código no es correcto');
    await login().expect(200);
  });

  it('empezar de nuevo invalida el QR anterior', async () => {
    const token = await ingresar();
    const viejo = (await pedir('inicio', token)).body.secreto;
    const nuevo = (await pedir('inicio', token)).body.secreto;

    await pedir('confirmacion', token, { codigo: await codigo(viejo) }).expect(
      400,
    );
    await pedir('confirmacion', token, { codigo: await codigo(nuevo) }).expect(
      200,
    );
  });

  it('una vez activa no se puede reemplazar el secreto sin desactivarla', async () => {
    const { token, secreto } = await activar();
    const antes = (await usuario()).dosPasosSecreto;

    await pedir('inicio', token).expect(409);
    await pedir('confirmacion', token, {
      codigo: await codigo(secreto),
    }).expect(409);

    expect((await usuario()).dosPasosSecreto).toBe(antes);
  });

  it('el ingreso pide el código después de la contraseña', async () => {
    const { secreto } = await activar();

    const sinCodigo = await login().expect(401);
    expect(sinCodigo.body.codigo).toBe('CODIGO_REQUERIDO');
    expect(sinCodigo.body.token).toBeUndefined();
    for (const vacio of ['', '  ', null]) {
      const res = await login({ codigo: vacio }).expect(401);
      expect(res.body.codigo).toBe('CODIGO_REQUERIDO');
    }

    const res = await login({ codigo: await codigo(secreto) }).expect(200);
    await estado(res.body.token).expect(200);
  });

  it('con la contraseña incorrecta no revela que está activa', async () => {
    const { secreto } = await activar();
    const res = await login({
      password: 'Otra12345',
      codigo: await codigo(secreto),
    }).expect(401);
    expect(res.body.message).toBe('Correo o contraseña incorrectos');
    expect(res.body.codigo).toBeUndefined();
  });

  it('acepta el código anterior y el siguiente, pero no más lejos', async () => {
    const { secreto } = await activar();
    const reiniciar = () =>
      prisma.usuario.update({
        where: { email: ANA },
        data: { dosPasosUltimo: null, intentosFallidos: 0 },
      });

    // Si está por cambiar el intervalo, el código anterior pasaría a ser viejo.
    const restantes = 30 - (segundos() % 30);
    if (restantes < 3) {
      await new Promise((listo) => setTimeout(listo, restantes * 1000));
    }
    for (const corrimiento of [-30, 30]) {
      await reiniciar();
      await login({ codigo: await codigo(secreto, corrimiento) }).expect(200);
    }
    for (const corrimiento of [-90, 90]) {
      await reiniciar();
      await login({ codigo: await codigo(secreto, corrimiento) }).expect(401);
    }
  });

  it('un código de la app sirve una sola vez, aunque lleguen dos pedidos juntos', async () => {
    const { secreto } = await activar();
    const actual = await codigo(secreto);

    const respuestas = await Promise.all([
      login({ codigo: actual }),
      login({ codigo: actual }),
    ]);

    expect(respuestas.map((r) => r.status).sort()).toEqual([200, 401]);
    const repetido = await login({ codigo: actual }).expect(401);
    expect(repetido.body.codigo).toBe('CODIGO_INCORRECTO');
  });

  it('el código con el que se activó no sirve para ingresar', async () => {
    const token = await ingresar();
    const { secreto } = (await pedir('inicio', token)).body;
    const usado = await codigo(secreto);
    await pedir('confirmacion', token, { codigo: usado }).expect(200);

    await login({ codigo: usado }).expect(401);
  });

  it('los códigos incorrectos bloquean la cuenta a los 5 intentos', async () => {
    const { secreto } = await activar();
    const malo = await incorrecto(secreto);

    for (let i = 0; i < 4; i++) {
      await login({ codigo: malo }).expect(401);
      // Acertar solo la contraseña no reinicia la cuenta de intentos.
      await login().expect(401);
    }
    const quinto = await login({ codigo: malo }).expect(403);
    expect(quinto.body.message).toContain('bloqueada');

    // Bloqueada: tampoco entra con el código correcto.
    await login({ codigo: await codigo(secreto) }).expect(403);
  });

  it('las contraseñas y los códigos incorrectos suman para el mismo bloqueo', async () => {
    const { secreto } = await activar();
    const malo = await incorrecto(secreto);
    for (let i = 0; i < 2; i++) {
      await login({ password: 'Otra12345' }).expect(401);
      await login({ codigo: malo }).expect(401);
    }
    await login({ codigo: malo }).expect(403);
  });

  it('un ingreso completo reinicia los intentos fallidos', async () => {
    const { secreto } = await activar();
    await login({ codigo: await incorrecto(secreto) }).expect(401);
    await login({ codigo: await codigo(secreto) }).expect(200);
    expect((await usuario()).intentosFallidos).toBe(0);
  });

  it('cada código de recuperación sirve una sola vez', async () => {
    const { token, recuperacion } = await activar();
    const [primero, segundo, tercero] = recuperacion;

    await login({ codigo: primero }).expect(200);
    await login({ codigo: primero }).expect(401);
    // Se puede escribir sin el guion y en minúsculas.
    await login({
      codigo: ` ${segundo.replace('-', ' ').toLowerCase()} `,
    }).expect(200);
    const juntos = await Promise.all([
      login({ codigo: tercero }),
      login({ codigo: tercero }),
    ]);
    expect(juntos.map((r) => r.status).sort()).toEqual([200, 401]);

    expect((await estado(token)).body.codigosRestantes).toBe(7);
  });

  it('para desactivarla pide la contraseña actual', async () => {
    const { token, recuperacion } = await activar();

    await pedir('desactivacion', token).expect(400);
    const res = await pedir('desactivacion', token, {
      password: 'Otra12345',
    }).expect(400);
    expect(res.body.message).toBe('La contraseña actual no es correcta');
    await login().expect(401);

    await pedir('desactivacion', token, { password }).expect(204);

    await login().expect(200);
    expect((await estado(token)).body).toEqual({
      activadaEn: null,
      codigosRestantes: 0,
    });
    // Al volver a activarla, los códigos de antes no sirven.
    await activar();
    await login({ codigo: recuperacion[0] }).expect(401);
  });

  it('restablecer la contraseña no la desactiva ni levanta el bloqueo', async () => {
    const { secreto } = await activar();
    const { id } = await usuario();
    const enlace = 'enlace-dos-pasos-e2e';
    await prisma.usuario.update({
      where: { id },
      data: { bloqueadoHasta: new Date(Date.now() + 60_000) },
    });
    await prisma.recuperacionPassword.create({
      data: {
        usuarioId: id,
        tokenHash: hashToken(enlace),
        expiraEn: new Date(Date.now() + 60_000),
      },
    });

    await request(app.getHttpServer())
      .post('/api/auth/restablecimiento')
      .send({ token: enlace, password: 'Nueva1234' })
      .expect(204);

    await login({ password: 'Nueva1234' }).expect(403);
    await prisma.usuario.update({
      where: { id },
      data: { bloqueadoHasta: null },
    });
    const res = await login({ password: 'Nueva1234' }).expect(401);
    expect(res.body.codigo).toBe('CODIGO_REQUERIDO');
    await login({
      password: 'Nueva1234',
      codigo: await codigo(secreto),
    }).expect(200);
  });

  it('no está disponible para la cuenta compartida', async () => {
    const token = await ingresar();
    await prisma.usuario.update({
      where: { email: ANA },
      data: { esCompartida: true },
    });
    await pedir('inicio', token).expect(403);
  });

  it('en la base no quedan el secreto ni los códigos a la vista', async () => {
    const { secreto, recuperacion } = await activar();
    const guardado = await prisma.usuario.findUniqueOrThrow({
      where: { email: ANA },
      include: { codigosRecuperacion: true },
    });
    const texto = JSON.stringify(guardado);
    expect(texto).not.toContain(secreto);
    for (const c of recuperacion) {
      expect(texto).not.toContain(c);
      expect(texto).not.toContain(c.replace('-', ''));
    }
  });

  it('el cifrado detecta otra clave o un dato alterado', () => {
    const cifrador = crearCifrador('una clave');
    const cifrado = cifrador.cifrar('SECRETO');
    expect(cifrador.descifrar(cifrado)).toBe('SECRETO');
    expect(cifrador.cifrar('SECRETO')).not.toBe(cifrado);
    expect(() => crearCifrador('otra').descifrar(cifrado)).toThrow();
    const alterado = Buffer.from(cifrado, 'base64');
    alterado[alterado.length - 1] ^= 1;
    expect(() => cifrador.descifrar(alterado.toString('base64'))).toThrow();
  });

  it('pide sesión', async () => {
    await request(app.getHttpServer()).get('/api/auth/dos-pasos').expect(401);
    for (const ruta of ['inicio', 'confirmacion', 'desactivacion']) {
      await request(app.getHttpServer())
        .post(`/api/auth/dos-pasos/${ruta}`)
        .expect(401);
    }
  });
});
