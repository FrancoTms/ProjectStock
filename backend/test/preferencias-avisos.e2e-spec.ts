import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { generate } from 'otplib';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { crearToken } from './../src/auth/token-enlace.js';
import { AppModule } from './../src/app.module.js';
import { EnvioAvisosService } from './../src/avisos/envio-avisos.service.js';
import {
  avisarSeguridad,
  publicarAviso,
} from './../src/avisos/publicar-aviso.js';
import { CorreoService, type Correo } from './../src/correo/correo.service.js';
import { cargarPlanes } from './../src/planes/cargar-planes.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { borrarEmpresas } from './borrar-empresas.js';
import { borrarUsuarios } from './borrar-usuarios.js';
import { verificarCorreo } from './verificar-correo.js';

type Preferencia = {
  tipo: string;
  obligatorio: boolean;
  sistema: boolean;
  correo: boolean;
};

describe('Preferencias de notificaciones (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let envio: EnvioAvisosService;

  const DOMINIO = '@pref-avisos-e2e.test';
  const SUFIJO = ' pref-avisos-e2e';
  const password = 'Segura123';
  const MINUTO = 60_000;

  const enviar = vi.fn<(correo: Correo) => Promise<void>>();

  let dueno: { id: string; token: string };
  let negocioId: string;

  const servidor = () => request(app.getHttpServer());
  const como = (token: string) => ({
    get: (url: string) =>
      servidor().get(`/api${url}`).set('Authorization', `Bearer ${token}`),
    post: (url: string) =>
      servidor().post(`/api${url}`).set('Authorization', `Bearer ${token}`),
    put: (url: string) =>
      servidor().put(`/api${url}`).set('Authorization', `Bearer ${token}`),
    patch: (url: string) =>
      servidor().patch(`/api${url}`).set('Authorization', `Bearer ${token}`),
  });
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
    const { id } = await prisma.usuario.findUniqueOrThrow({ where: { email } });
    return { id, token: res.body.token as string };
  };
  const crearEmpresa = async (token: string, nombre: string) =>
    (
      await como(token)
        .post('/empresas')
        .send({ nombre: `${nombre}${SUFIJO}`, plan: 'BASICO' })
        .expect(201)
    ).body.id as string;
  const crearEmpleado = async (nombre: string) => {
    const cuenta = await registrar(nombre);
    const { id: rolId } = await prisma.rol.findFirstOrThrow({
      where: { negocioId, clave: 'EMPLEADO' },
    });
    await prisma.usuario.update({
      where: { id: cuenta.id },
      data: { negocioId, rolId },
    });
    return cuenta;
  };
  const avisar = (titulo: string) =>
    publicarAviso(prisma, negocioId, {
      tipo: 'INVITACION_ACEPTADA',
      titulo,
      mensaje: 'Detalle del aviso',
    });
  const elegir = (token: string, sistema: boolean, correo: boolean) =>
    como(token)
      .put('/avisos/preferencias/INVITACION_ACEPTADA')
      .send({ sistema, correo });
  const preferencias = async (token: string) =>
    (await como(token).get('/avisos/preferencias').expect(200))
      .body as Preferencia[];
  const titulos = async (token: string) =>
    (
      (await como(token).get('/avisos').expect(200)).body.avisos as {
        titulo: string;
      }[]
    ).map((a) => a.titulo);
  // Solo los de esta empresa: los otros archivos corren en paralelo.
  const despachar = (dentroDe = 0) =>
    envio.enviarPendientes(new Date(Date.now() + dentroDe + 1000), {
      negocioId,
    });
  const asuntos = () => enviar.mock.calls.map(([correo]) => correo.asunto);
  const limpiar = async () => {
    await borrarUsuarios(prisma, { email: { endsWith: DOMINIO } });
    await borrarEmpresas(prisma, { nombre: { endsWith: SUFIJO } });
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
    envio = app.get(EnvioAvisosService);
    await cargarPlanes(prisma);
  });

  beforeEach(async () => {
    await limpiar();
    enviar.mockReset().mockResolvedValue(undefined);
    dueno = await registrar('dueno');
    negocioId = await crearEmpresa(dueno.token, 'Cadena');
    // El registro manda el correo de verificación.
    enviar.mockClear();
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  it('empieza con todo dentro del sistema y nada por correo, salvo vencimiento y seguridad', async () => {
    const canales = (await preferencias(dueno.token)).map(
      ({ tipo, obligatorio, sistema, correo }) => ({
        tipo,
        obligatorio,
        sistema,
        correo,
      }),
    );
    const inicial = { obligatorio: false, sistema: true, correo: false };
    expect(canales).toEqual([
      { tipo: 'STOCK_MINIMO', ...inicial },
      { tipo: 'VENCIMIENTO_LOTES', ...inicial },
      { tipo: 'TRANSFERENCIA', ...inicial },
      { tipo: 'INVITACION_ACEPTADA', ...inicial },
      { tipo: 'PLAN_CAMBIADO', ...inicial },
      { tipo: 'PLAN_VENCIMIENTO', ...inicial, correo: true },
      {
        tipo: 'SEGURIDAD_CUENTA',
        obligatorio: true,
        sistema: true,
        correo: true,
      },
    ]);
    await avisar('Uno');
    await despachar();
    expect(await titulos(dueno.token)).toEqual(['Uno']);
    expect(enviar).not.toHaveBeenCalled();
  });

  it('cada canal se activa por separado y vale para los avisos siguientes', async () => {
    await avisar('Antes');
    await elegir(dueno.token, false, true).expect(204);
    await avisar('Solo correo');
    await despachar();
    expect(await titulos(dueno.token)).toEqual(['Antes']);
    const { body } = await como(dueno.token)
      .get('/avisos/sin-leer')
      .expect(200);
    expect(body.cantidad).toBe(1);
    expect(asuntos()).toEqual(['Solo correo']);

    await elegir(dueno.token, false, false).expect(204);
    await avisar('Ninguno');
    await elegir(dueno.token, true, true).expect(204);
    await avisar('Los dos');
    await despachar();
    expect(await titulos(dueno.token)).toEqual(['Los dos', 'Antes']);
    expect(asuntos()).toEqual(['Solo correo', 'Los dos']);
    expect(await prisma.aviso.count({ where: { negocioId } })).toBe(3);

    const guardada = (await preferencias(dueno.token)).find(
      (p) => p.tipo === 'INVITACION_ACEPTADA',
    );
    expect(guardada).toMatchObject({ sistema: true, correo: true });
  });

  it('el correo dice de qué se trata, a dónde ir y cómo dejar de recibirlo', async () => {
    await elegir(dueno.token, true, true).expect(204);
    await avisar('Uno');
    await despachar();
    const [[correo]] = enviar.mock.calls;
    expect(correo).toMatchObject({ para: `dueno${DOMINIO}`, asunto: 'Uno' });
    expect(correo.texto).toContain('Detalle del aviso');
    expect(correo.texto).toContain('/usuarios');
    expect(correo.texto).toContain(`Cadena${SUFIJO}`);
    expect(correo.texto).toContain('/perfil/avisos');
  });

  it('la elección es de cada usuario y solo sobre lo que puede recibir', async () => {
    const empleado = await crearEmpleado('empleado');
    expect((await preferencias(empleado.token)).map((p) => p.tipo)).toEqual([
      'STOCK_MINIMO',
      'VENCIMIENTO_LOTES',
      'SEGURIDAD_CUENTA',
    ]);
    await elegir(empleado.token, true, true).expect(404);
    await como(dueno.token)
      .put('/avisos/preferencias/NO_EXISTE')
      .send({ sistema: true, correo: true })
      .expect(404);

    const otro = await registrar('otro');
    await crearEmpresa(otro.token, 'Otra');
    await elegir(otro.token, false, false).expect(204);
    await avisar('Uno');
    expect(await titulos(dueno.token)).toEqual(['Uno']);
  });

  it('rechaza pedidos incompletos, sin sesión o sin empresa', async () => {
    await como(dueno.token)
      .put('/avisos/preferencias/INVITACION_ACEPTADA')
      .send({ sistema: true })
      .expect(400);
    await servidor().get('/api/avisos/preferencias').expect(401);
    const sinEmpresa = await registrar('sin-empresa');
    await como(sinEmpresa.token).get('/avisos/preferencias').expect(403);
    await elegir(sinEmpresa.token, true, true).expect(403);
  });

  it('los de seguridad no se pueden desactivar y llegan solo a esa cuenta', async () => {
    const empleado = await crearEmpleado('empleado');
    await como(empleado.token)
      .put('/avisos/preferencias/SEGURIDAD_CUENTA')
      .send({ sistema: false, correo: false })
      .expect(400);
    // Aunque la fila exista en la base, no cambia nada.
    await prisma.preferenciaAviso.create({
      data: {
        usuarioId: empleado.id,
        negocioId,
        tipo: 'SEGURIDAD_CUENTA',
        sistema: false,
        correo: false,
      },
    });
    enviar.mockClear();
    await como(empleado.token)
      .patch('/perfil/password')
      .send({ passwordActual: password, passwordNueva: 'Nueva1234' })
      .expect(204);
    await despachar();
    const titulo = 'Cambió la contraseña de tu cuenta';
    expect(await titulos(empleado.token)).toEqual([titulo]);
    expect(await titulos(dueno.token)).toEqual([]);
    expect(enviar.mock.calls).toEqual([
      [expect.objectContaining({ para: `empleado${DOMINIO}`, asunto: titulo })],
    ]);
    const visibles = await preferencias(empleado.token);
    expect(visibles).toContainEqual(
      expect.objectContaining({
        tipo: 'SEGURIDAD_CUENTA',
        sistema: true,
        correo: true,
      }),
    );
  });

  it('avisa por cada cambio que afecta la seguridad de la cuenta', async () => {
    const empleado = await crearEmpleado('empleado');
    const inicio = await como(empleado.token)
      .post('/auth/dos-pasos/inicio')
      .expect(200);
    await como(empleado.token)
      .post('/auth/dos-pasos/confirmacion')
      .send({ codigo: await generate({ secret: inicio.body.secreto }) })
      .expect((res) => expect(res.status).toBeLessThan(300));
    await como(empleado.token)
      .post('/auth/dos-pasos/desactivacion')
      .send({ password })
      .expect((res) => expect(res.status).toBeLessThan(300));
    const { token, tokenHash } = crearToken();
    await prisma.recuperacionPassword.create({
      data: {
        usuarioId: empleado.id,
        tokenHash,
        expiraEn: new Date(Date.now() + MINUTO),
      },
    });
    await servidor()
      .post('/api/auth/restablecimiento')
      .send({ token, password: 'Nueva1234' })
      .expect((res) => expect(res.status).toBeLessThan(300));
    await como(dueno.token)
      .patch(`/usuarios/${empleado.id}/password`)
      .send({ password: 'Otra12345' })
      .expect((res) => expect(res.status).toBeLessThan(300));

    const avisos = await prisma.avisoUsuario.findMany({
      where: { negocioId },
      orderBy: { recibidoEn: 'asc' },
      select: { usuarioId: true, aviso: { select: { titulo: true } } },
    });
    expect(avisos.map((a) => a.aviso.titulo)).toEqual([
      'Activaste la verificación en dos pasos',
      'Desactivaste la verificación en dos pasos',
      'Cambió la contraseña de tu cuenta',
      'Cambió la contraseña de tu cuenta',
    ]);
    expect(avisos.every((a) => a.usuarioId === empleado.id)).toBe(true);
  });

  it('definir la contraseña propia en el primer ingreso no avisa', async () => {
    await prisma.usuario.update({
      where: { id: dueno.id },
      data: { passwordInicial: true },
    });
    await como(dueno.token)
      .patch('/perfil/password')
      .send({ passwordActual: password, passwordNueva: 'Nueva1234' })
      .expect(204);
    expect(await titulos(dueno.token)).toEqual([]);
  });

  it('una cuenta sin empresa puede cambiar su contraseña, sin aviso', async () => {
    const sinEmpresa = await registrar('sin-empresa');
    await como(sinEmpresa.token)
      .patch('/perfil/password')
      .send({ passwordActual: password, passwordNueva: 'Nueva1234' })
      .expect(204);
    expect(
      await prisma.avisoUsuario.count({ where: { usuarioId: sinEmpresa.id } }),
    ).toBe(0);
  });

  it('si la operación se deshace no queda ningún correo para mandar', async () => {
    await elegir(dueno.token, true, true).expect(204);
    await expect(
      prisma.$transaction(async (tx) => {
        await publicarAviso(tx, negocioId, {
          tipo: 'INVITACION_ACEPTADA',
          titulo: 'Uno',
          mensaje: 'Detalle del aviso',
        });
        throw new Error('se deshace');
      }),
    ).rejects.toThrow('se deshace');
    await despachar();
    expect(enviar).not.toHaveBeenCalled();
  });

  it('manda cada correo una sola vez, aunque haya dos envíos a la vez', async () => {
    await elegir(dueno.token, true, true).expect(204);
    await avisar('Uno');
    await Promise.all([despachar(), despachar()]);
    await despachar(60 * MINUTO);
    expect(enviar).toHaveBeenCalledTimes(1);
  });

  it('si el servidor de correo falla reintenta más tarde, hasta un día', async () => {
    await elegir(dueno.token, true, true).expect(204);
    await avisar('Uno');
    enviar.mockRejectedValue(new Error('sin conexión'));
    await despachar();
    await despachar();
    expect(enviar).toHaveBeenCalledTimes(1);
    await despachar(2 * MINUTO);
    expect(enviar).toHaveBeenCalledTimes(2);
    enviar.mockResolvedValue(undefined);
    await despachar(10 * MINUTO);
    await despachar(60 * MINUTO);
    expect(enviar).toHaveBeenCalledTimes(3);

    await avisar('Viejo');
    await despachar(25 * 60 * MINUTO);
    await despachar();
    expect(enviar).toHaveBeenCalledTimes(3);
  });

  it('no manda correos a cuentas desactivadas ni a correos sin verificar', async () => {
    const empleado = await crearEmpleado('empleado');
    enviar.mockClear();
    const textos = { titulo: 'Seguridad', mensaje: 'Detalle' };
    await avisarSeguridad(prisma, empleado.id, textos);
    await avisarSeguridad(prisma, dueno.id, textos);
    await prisma.usuario.update({
      where: { id: empleado.id },
      data: { activo: false },
    });
    await prisma.usuario.update({
      where: { id: dueno.id },
      data: { emailVerificado: false },
    });
    await despachar();
    expect(enviar).not.toHaveBeenCalled();
  });
});
