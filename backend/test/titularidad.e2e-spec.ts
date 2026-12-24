import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { EnvioAvisosService } from './../src/avisos/envio-avisos.service.js';
import { type Correo, CorreoService } from './../src/correo/correo.service.js';
import type { Prisma } from './../src/generated/prisma/client.js';
import { BajaPlanService } from './../src/planes/baja-plan.service.js';
import { cargarPlanes } from './../src/planes/cargar-planes.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { borrarEmpresas } from './borrar-empresas.js';
import { borrarUsuarios } from './borrar-usuarios.js';
import { verificarCorreo } from './verificar-correo.js';

type Metodo = 'get' | 'post' | 'patch';
type Cuenta = { id: string; email: string; token: string };

describe('Transferencia de titularidad (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const enviar = vi.fn<(correo: Correo) => Promise<void>>();

  const DOMINIO = '@titularidad-e2e.test';
  const SUFIJO = ' titularidad-e2e';
  const EMPRESA = `Kiosco${SUFIJO}`;
  const password = 'Segura123';
  const INEXISTENTE = '00000000-0000-4000-8000-000000000000';

  let dueno: Cuenta;
  let negocioId: string;
  let roles: Record<string, string>;

  const pedir = (token: string, metodo: Metodo, url: string, datos?: object) =>
    request(app.getHttpServer())
      [metodo](`/api/${url}`)
      .set('Authorization', `Bearer ${token}`)
      .send(datos);
  const ingresar = async (email: string) =>
    (
      await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email, password })
        .expect(200)
    ).body.token as string;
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
    await ponerPlan('COMPLETO', negocio);
    return { id, email, token, negocio };
  };
  const ponerPlan = (codigo: string, negocio = negocioId) =>
    prisma.suscripcion.update({
      where: { negocioId: negocio },
      data: { plan: { connect: { codigo } } },
    });
  const cambiar = (id: string, data: Prisma.UsuarioUncheckedUpdateInput) =>
    prisma.usuario.update({ where: { id }, data });
  const crearUsuario = async (
    nombre: string,
    clave = 'ADMINISTRADOR',
  ): Promise<Cuenta> => {
    const email = `${nombre.toLowerCase()}${DOMINIO}`;
    const { id } = (
      await pedir(dueno.token, 'post', 'usuarios', {
        nombre,
        email,
        password,
        rolId: roles[clave],
      }).expect(201)
    ).body as { id: string };
    await cambiar(id, { passwordInicial: false });
    return { id, email, token: await ingresar(email) };
  };
  const transferir = (de: Cuenta, a: string, datos: object = { password }) =>
    pedir(de.token, 'post', `usuarios/${a}/titularidad`, datos);
  const claveDe = async (id: string) =>
    (
      await prisma.usuario.findUniqueOrThrow({
        where: { id },
        select: { rol: { select: { clave: true } } },
      })
    ).rol?.clave;
  const duenosActivos = async () =>
    (
      await prisma.usuario.findMany({
        where: { negocioId, activo: true, rol: { clave: 'DUENO' } },
        select: { id: true },
      })
    ).map(({ id }) => id);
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
    await cargarPlanes(prisma);
  });

  beforeEach(async () => {
    enviar.mockReset().mockResolvedValue();
    await limpiar();
    const { negocio, ...cuenta } = await crearDueno('Ana', EMPRESA);
    dueno = cuenta;
    negocioId = negocio;
    const lista = await prisma.rol.findMany({ where: { negocioId } });
    roles = Object.fromEntries(lista.map((r) => [r.clave, r.id]));
    enviar.mockClear(); // el de verificación del registro
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  describe('transferir', () => {
    it.each(['ADMINISTRADOR', 'EMPLEADO'])(
      'un usuario con rol %s pasa a ser Dueño y el anterior, Administrador',
      async (clave) => {
        const beto = await crearUsuario('Beto', clave);
        await transferir(dueno, beto.id).expect(204);

        expect(await duenosActivos()).toEqual([beto.id]);
        expect(await claveDe(dueno.id)).toBe('ADMINISTRADOR');
        // Rige en el pedido siguiente, con las sesiones que ya tenían abiertas.
        await pedir(beto.token, 'get', 'plan').expect(200);
        await pedir(dueno.token, 'get', 'plan').expect(403);
        await pedir(dueno.token, 'get', 'usuarios').expect(200);
      },
    );

    it('el nuevo Dueño puede devolverla; el anterior ya no puede transferir', async () => {
      const beto = await crearUsuario('Beto');
      const carla = await crearUsuario('Carla');
      await transferir(dueno, beto.id).expect(204);
      await transferir(dueno, carla.id).expect(403);
      await transferir(beto, dueno.id).expect(204);
      expect(await duenosActivos()).toEqual([dueno.id]);
    });

    it('les manda un correo a las dos personas y a nadie más', async () => {
      const beto = await crearUsuario('Beto');
      await crearUsuario('Carla');
      await transferir(dueno, beto.id).expect(204);
      await app
        .get(EnvioAvisosService)
        .enviarPendientes(new Date(Date.now() + 1000), { negocioId });

      const correos = enviar.mock.calls.map(([correo]) => correo);
      expect(correos).toHaveLength(2);
      expect(correos.find((c) => c.para === beto.email)).toMatchObject({
        asunto: `Ahora sos Dueño de ${EMPRESA}`,
        texto: expect.stringContaining('Ana te transfirió la titularidad'),
      });
      expect(correos.find((c) => c.para === dueno.email)).toMatchObject({
        asunto: `Transferiste la titularidad de ${EMPRESA}`,
        texto: expect.stringContaining('Beto ahora es Dueño'),
      });
    });

    it('queda en el registro de actividad, sin la contraseña', async () => {
      const beto = await crearUsuario('Beto');
      await transferir(dueno, beto.id).expect(204);
      const res = await pedir(
        beto.token,
        'get',
        'auditoria?accion=empresa.transferir_titularidad',
      ).expect(200);
      expect(res.body.registros).toEqual([
        expect.objectContaining({
          autor: 'Ana',
          entidad: EMPRESA,
          cambios: [
            {
              campo: 'titular',
              nombre: 'Dueño',
              antes: 'Ana',
              despues: 'Beto',
            },
          ],
        }),
      ]);
      expect(JSON.stringify(res.body)).not.toContain(password);
    });
  });

  describe('rechazos', () => {
    // Nada cambió: ni los roles, ni avisos, ni registro.
    const sinCambios = async () => {
      expect(await duenosActivos()).toEqual([dueno.id]);
      const donde = { negocioId };
      expect(await prisma.aviso.count({ where: donde })).toBe(0);
      expect(
        await prisma.auditoria.count({
          where: { ...donde, accion: 'empresa.transferir_titularidad' },
        }),
      ).toBe(0);
    };

    it('sin la contraseña correcta', async () => {
      const beto = await crearUsuario('Beto');
      const res = await transferir(dueno, beto.id, {
        password: 'Otra12345',
      }).expect(400);
      expect(res.body.message).toBe('La contraseña actual no es correcta');
      await transferir(dueno, beto.id, {}).expect(400);
      await transferir(dueno, beto.id, { password: '' }).expect(400);
      await sinCambios();
    });

    it('quien no es el Dueño, aunque sea administrador', async () => {
      const beto = await crearUsuario('Beto');
      const eva = await crearUsuario('Eva', 'EMPLEADO');
      for (const cuenta of [beto, eva]) {
        await transferir(cuenta, cuenta.id).expect(403);
        await transferir(cuenta, eva.id).expect(403);
      }
      await sinCambios();
    });

    it('a uno mismo o a alguien que no es de la empresa', async () => {
      const ajeno = await crearDueno('Ajeno', `Almacén${SUFIJO}`);
      await transferir(dueno, dueno.id).expect(400);
      for (const id of [ajeno.id, INEXISTENTE, 'no-es-un-id']) {
        await transferir(dueno, id).expect(404);
      }
      expect(await claveDe(ajeno.id)).toBe('DUENO');
      await sinCambios();
    });

    it.each<[string, Prisma.UsuarioUncheckedUpdateInput, RegExp]>([
      ['un usuario desactivado', { activo: false }, /desactivado/],
      ['la cuenta compartida', { esCompartida: true }, /compartida/],
      [
        'quien tiene la contraseña inicial',
        { passwordInicial: true },
        /su propia contraseña/,
      ],
      [
        'quien no verificó su correo',
        { emailVerificado: false },
        /no verificó su correo/,
      ],
    ])('a %s', async (_, datos, mensaje) => {
      const beto = await crearUsuario('Beto');
      await cambiar(beto.id, datos);
      const res = await transferir(dueno, beto.id).expect(409);
      expect(res.body.message).toMatch(mensaje);
      await sinCambios();
    });

    it('si el Dueño no verificó su correo', async () => {
      const beto = await crearUsuario('Beto');
      await cambiar(dueno.id, { emailVerificado: false });
      const res = await transferir(dueno, beto.id).expect(409);
      expect(res.body.message).toMatch(/verificar tu correo/);
      await sinCambios();
    });

    it('con un plan sin cuentas propias', async () => {
      const beto = await crearUsuario('Beto');
      await ponerPlan('INTERMEDIO');
      const res = await transferir(dueno, beto.id).expect(403);
      expect(res.body.codigo).toBe('FUNCION_NO_INCLUIDA');
      await sinCambios();
    });

    it('con una baja de plan programada, hasta que se cancela', async () => {
      const beto = await crearUsuario('Beto');
      const plan = await prisma.plan.findUniqueOrThrow({
        where: { codigo: 'BASICO' },
      });
      const programar = (planBajaId: string | null) =>
        prisma.suscripcion.update({
          where: { negocioId },
          data: { planBajaId },
        });
      await programar(plan.id);
      const res = await transferir(dueno, beto.id).expect(409);
      expect(res.body.message).toMatch(/baja de plan/);
      await sinCambios();
      await programar(null);
      await transferir(dueno, beto.id).expect(204);
    });
  });

  describe('siempre hay un Dueño activo', () => {
    it('no se lo puede desactivar ni cambiarle el rol', async () => {
      const beto = await crearUsuario('Beto');
      await transferir(dueno, beto.id).expect(204);
      // El anterior es administrador y gestiona usuarios, pero no al Dueño.
      const intentos: [Cuenta, string, object, number][] = [
        [dueno, 'estado', { activo: false }, 409],
        [dueno, 'rol', { rolId: roles.EMPLEADO }, 409],
        [dueno, 'password', { password: 'Nueva1234' }, 409],
        [beto, 'estado', { activo: false }, 400],
        [beto, 'rol', { rolId: roles.EMPLEADO }, 400],
      ];
      for (const [actor, que, datos, estado] of intentos) {
        await pedir(
          actor.token,
          'patch',
          `usuarios/${beto.id}/${que}`,
          datos,
        ).expect(estado);
      }
      expect(await duenosActivos()).toEqual([beto.id]);
    });

    it('dos transferencias a la vez dejan un solo Dueño', async () => {
      const beto = await crearUsuario('Beto');
      const carla = await crearUsuario('Carla');
      const estados = (
        await Promise.all([
          transferir(dueno, beto.id),
          transferir(dueno, carla.id),
        ])
      ).map((r) => r.status);
      expect(estados.filter((e) => e === 204)).toHaveLength(1);
      expect(estados.every((e) => [204, 403, 409].includes(e))).toBe(true);
      expect(await duenosActivos()).toHaveLength(1);
      expect(await claveDe(dueno.id)).toBe('ADMINISTRADOR');
    });

    // Reproduce el cruce: el otro cambio ya pasó sus controles y espera la fila
    // mientras se confirma la transferencia.
    it.each<[string, object]>([
      ['estado', { activo: false }],
      ['rol', { rolId: 'EMPLEADO' }],
      ['password', { password: 'Nueva1234' }],
    ])(
      'un cambio de %s que se cruza con la transferencia no afecta al nuevo Dueño',
      async (que, datos) => {
        const beto = await crearUsuario('Beto');
        const carla = await crearUsuario('Carla');
        const cuerpo = 'rolId' in datos ? { rolId: roles.EMPLEADO } : datos;
        const { passwordHash } = await prisma.usuario.findUniqueOrThrow({
          where: { id: beto.id },
        });
        const cruzado = await prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM usuarios WHERE id = ${beto.id} FOR UPDATE`;
          const pedido = pedir(
            carla.token,
            'patch',
            `usuarios/${beto.id}/${que}`,
            cuerpo,
          ).then((r) => r.status);
          await vi.waitFor(
            async () => {
              const [{ esperando }] = await prisma.$queryRaw<
                { esperando: bigint }[]
              >`SELECT COUNT(*) AS esperando FROM performance_schema.data_locks
                WHERE lock_status = 'WAITING' AND lock_data = ${`'${beto.id}'`}`;
              expect(Number(esperando)).toBeGreaterThan(0);
            },
            { timeout: 4000, interval: 50 },
          );
          await tx.usuario.update({
            where: { id: dueno.id },
            data: { rolId: roles.ADMINISTRADOR },
          });
          await tx.usuario.update({
            where: { id: beto.id },
            data: { rolId: roles.DUENO },
          });
          return { pedido };
        });
        expect(await cruzado.pedido).toBe(409);
        expect(await duenosActivos()).toEqual([beto.id]);
        const despues = await prisma.usuario.findUniqueOrThrow({
          where: { id: beto.id },
        });
        expect(despues.passwordHash).toBe(passwordHash);
      },
    );

    it('la baja de plan no desactiva al nuevo Dueño', async () => {
      const beto = await crearUsuario('Beto');
      await transferir(dueno, beto.id).expect(204);
      const plan = await prisma.plan.findUniqueOrThrow({
        where: { codigo: 'BASICO' },
      });
      await prisma.suscripcion.update({
        where: { negocioId },
        data: {
          planBajaId: plan.id,
          bajaAplicaEn: new Date(Date.now() - 1000),
        },
      });
      await app.get(BajaPlanService).aplicarVencidas();
      expect(await duenosActivos()).toEqual([beto.id]);
      expect(
        (await prisma.usuario.findUniqueOrThrow({ where: { id: dueno.id } }))
          .activo,
      ).toBe(false);
    });
  });
});
