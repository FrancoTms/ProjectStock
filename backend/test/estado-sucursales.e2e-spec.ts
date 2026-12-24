import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { Prisma } from './../src/generated/prisma/client.js';
import { cargarPlanes } from './../src/planes/cargar-planes.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { AccesoSucursalesService } from './../src/sucursales/acceso-sucursales.service.js';
import { SucursalesService } from './../src/sucursales/sucursales.service.js';
import { borrarEmpresas } from './borrar-empresas.js';
import { borrarUsuarios } from './borrar-usuarios.js';
import { verificarCorreo } from './verificar-correo.js';

describe('Desactivar sucursales y cambiar la principal (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let acceso: AccesoSucursalesService;

  const DOMINIO = '@estado-sucursales-e2e.test';
  const SUFIJO = ' estado-sucursales-e2e';
  const password = 'Segura123';

  let dueno: string;
  let duenoId: string;
  let negocioId: string;
  let suc: { centro: string; norte: string; sur: string };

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
  const crearEmpresa = async (token: string, nombre: string) => {
    const res = await como(token)
      .post('/empresas')
      .send({ nombre: `${nombre}${SUFIJO}`, plan: 'BASICO' })
      .expect(201);
    return res.body.id as string;
  };
  const cambiarPlan = (codigo: string) =>
    prisma.suscripcion.update({
      where: { negocioId },
      data: { plan: { connect: { codigo } } },
    });
  const crearSucursal = async (nombre: string) => {
    const res = await como(dueno)
      .post('/sucursales')
      .send({ nombre })
      .expect(201);
    return res.body.id as string;
  };
  // Empleado de la empresa que trabaja en esas sucursales.
  const crearEmpleado = async (nombre: string, sucursalIds: string[]) => {
    const cuenta = await registrar(nombre);
    const rol = await prisma.rol.findFirstOrThrow({
      where: { negocioId, clave: 'EMPLEADO' },
    });
    await prisma.usuario.update({
      where: { id: cuenta.id },
      data: { negocioId, rolId: rol.id },
    });
    await prisma.usuarioSucursal.createMany({
      data: sucursalIds.map((sucursalId) => ({
        usuarioId: cuenta.id,
        sucursalId,
        negocioId,
      })),
    });
    return cuenta;
  };
  const estado = (id: string, activa: unknown, token = dueno) =>
    como(token).patch(`/sucursales/${id}/estado`).send({ activa });
  const principal = (id: string, token = dueno) =>
    como(token).put(`/sucursales/${id}/principal`);
  const principales = async () =>
    (
      await prisma.sucursal.findMany({
        where: { negocioId, esPrincipal: true },
        select: { id: true },
      })
    ).map((s) => s.id);
  const nombres = (lista: { nombre: string }[]) => lista.map((s) => s.nombre);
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
    acceso = app.get(AccesoSucursalesService);
    await cargarPlanes(prisma);
  });

  beforeEach(async () => {
    await limpiar();
    ({ token: dueno, id: duenoId } = await registrar('dueno'));
    negocioId = await crearEmpresa(dueno, 'Cadena');
    await cambiarPlan('COMPLETO');
    suc = {
      centro: (await principales())[0],
      norte: await crearSucursal('Norte'),
      sur: await crearSucursal('Sur'),
    };
  });

  afterEach(() => vi.restoreAllMocks());

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  it('desactivada deja de aparecer para operar, pero sigue en el listado', async () => {
    await como(dueno)
      .put('/sucursales/activa')
      .send({ sucursalId: suc.norte })
      .expect(200);
    const res = await estado(suc.norte, false).expect(200);
    expect(res.body).toMatchObject({
      id: suc.norte,
      activa: false,
      usuariosSinSucursal: 0,
    });

    const activa = await como(dueno).get('/sucursales/activa').expect(200);
    expect(nombres(activa.body.disponibles)).toEqual(['Casa central', 'Sur']);
    expect(activa.body.sucursal).toBeNull();
    await expect(acceso.exigir(duenoId, suc.norte)).rejects.toMatchObject({
      status: 403,
    });
    await como(dueno)
      .put('/sucursales/activa')
      .send({ sucursalId: suc.norte })
      .expect(403);

    const lista = await como(dueno).get('/sucursales').expect(200);
    expect(
      lista.body.sucursales.find((s: { id: string }) => s.id === suc.norte),
    ).toMatchObject({ nombre: 'Norte', activa: false });
  });

  it('se puede reactivar, y repetir el pedido no cambia nada', async () => {
    await estado(suc.norte, false).expect(200);
    await estado(suc.norte, false).expect(200);
    const res = await estado(suc.norte, true).expect(200);
    expect(res.body.activa).toBe(true);
    await estado(suc.norte, true).expect(200);
    await acceso.exigir(duenoId, suc.norte);
  });

  it('la principal no se desactiva sin elegir otra antes', async () => {
    const res = await estado(suc.centro, false).expect(409);
    expect(res.body.message).toBe(
      'No se puede desactivar la sucursal principal: primero elegí otra como principal',
    );

    const nueva = await principal(suc.norte).expect(200);
    expect(nueva.body).toMatchObject({ id: suc.norte, esPrincipal: true });
    expect(await principales()).toEqual([suc.norte]);
    await estado(suc.centro, false).expect(200);
    await estado(suc.norte, false).expect(409);
  });

  it('una desactivada no puede ser la principal', async () => {
    await estado(suc.norte, false).expect(200);
    const res = await principal(suc.norte).expect(409);
    expect(res.body.message).toContain('reactivala primero');
    expect(await principales()).toEqual([suc.centro]);
  });

  it('con cambios a la vez queda una sola principal, y activa', async () => {
    await Promise.all([
      principal(suc.norte),
      principal(suc.sur),
      estado(suc.norte, false),
      estado(suc.sur, false),
    ]);
    const ids = await principales();
    expect(ids).toHaveLength(1);
    const elegida = await prisma.sucursal.findUniqueOrThrow({
      where: { id: ids[0] },
    });
    expect(elegida.activa).toBe(true);
  });

  describe('usuarios asignados', () => {
    it('avisa cuántos quedan sin sucursal y les conserva la asignación', async () => {
      const solo = await crearEmpleado('solo', [suc.norte]);
      await crearEmpleado('varias', [suc.norte, suc.sur]);
      const res = await estado(suc.norte, false).expect(200);
      expect(res.body.usuariosSinSucursal).toBe(1);

      let mias = await como(solo.token).get('/sucursales/mias').expect(200);
      expect(mias.body).toEqual([]);
      await expect(acceso.paraOperar(solo.id)).rejects.toMatchObject({
        status: 400,
      });
      const usuarios = await como(dueno).get('/usuarios').expect(200);
      const deLista = (email: string) =>
        usuarios.body.find((u: { email: string }) =>
          u.email.startsWith(email),
        ) as { sucursales: { nombre: string }[] };
      expect(deLista('solo').sucursales).toEqual([]);
      expect(nombres(deLista('varias').sucursales)).toEqual(['Sur']);

      await estado(suc.norte, true).expect(200);
      mias = await como(solo.token).get('/sucursales/mias').expect(200);
      expect(nombres(mias.body)).toEqual(['Norte']);
    });

    it('asignarle otras no pierde la desactivada', async () => {
      const empleado = await crearEmpleado('empleado', [suc.norte, suc.sur]);
      await estado(suc.norte, false).expect(200);
      await como(dueno)
        .put(`/usuarios/${empleado.id}/sucursales`)
        .send({ sucursalIds: [suc.centro] })
        .expect(200);
      await estado(suc.norte, true).expect(200);
      const mias = await como(empleado.token)
        .get('/sucursales/mias')
        .expect(200);
      expect(nombres(mias.body)).toEqual(['Casa central', 'Norte']);
    });

    it('sin permiso no se puede', async () => {
      const { token } = await crearEmpleado('empleado', [suc.norte]);
      await estado(suc.norte, false, token).expect(403);
      await principal(suc.norte, token).expect(403);
    });
  });

  describe('plan', () => {
    it('reactivar ocupa lugar en el plan', async () => {
      await estado(suc.norte, false).expect(200);
      await estado(suc.sur, false).expect(200);
      await cambiarPlan('BASICO');
      const res = await estado(suc.norte, true).expect(403);
      expect(res.body.codigo).toBe('LIMITE_ALCANZADO');
    });

    it('la que quedó fuera del plan no puede ser principal y vuelve solo para consulta', async () => {
      await cambiarPlan('BASICO');
      await prisma.sucursal.updateMany({
        where: { negocioId, esPrincipal: false },
        data: { soloConsulta: true },
      });
      const res = await principal(suc.norte).expect(409);
      expect(res.body.message).toBe(
        'Tu plan no incluye esta sucursal: no puede ser la principal',
      );
      await estado(suc.norte, false).expect(200);
      const vuelta = await estado(suc.norte, true).expect(200);
      expect(vuelta.body).toMatchObject({ activa: true, soloConsulta: true });
    });
  });

  it('con stock no se desactiva; en 0, sí', async () => {
    await como(dueno)
      .post('/productos')
      .send({ nombre: 'Yerba', unidadMedida: 'KG', precioVenta: 100 })
      .expect(201);
    const guardar = (cantidad: number) =>
      prisma.stock.updateMany({
        where: { sucursalId: suc.norte },
        data: { cantidad },
      });
    for (const cantidad of [0.5, -1]) {
      await guardar(cantidad);
      const res = await estado(suc.norte, false).expect(409);
      expect(res.body.message).toBe(
        'No se puede desactivar la sucursal: todavía tiene stock',
      );
    }
    // El stock de una sucursal no traba a las demás.
    await estado(suc.sur, false).expect(200);
    await guardar(0);
    await estado(suc.norte, false).expect(200);
  });

  // Todavía no hay tabla de transferencias: se simula.
  it.each([
    [{ stock: false, transferencias: true }, 'transferencias pendientes'],
    [
      { stock: true, transferencias: true },
      'stock y transferencias pendientes',
    ],
  ])('no se desactiva con %o', async (pendientes, motivo) => {
    vi.spyOn(app.get(SucursalesService), 'pendientes').mockResolvedValue(
      pendientes,
    );
    const res = await estado(suc.norte, false).expect(409);
    expect(res.body.message).toBe(
      `No se puede desactivar la sucursal: todavía tiene ${motivo}`,
    );
    const norte = await prisma.sucursal.findUniqueOrThrow({
      where: { id: suc.norte },
    });
    expect(norte.activa).toBe(true);
  });

  // Si falla: ya hay una tabla de transferencias. Sumala a
  // SucursalesService.pendientes(), probá el bloqueo con datos reales y sacá
  // este test.
  it('todavía no hay tablas de transferencias', () => {
    const tablas = Object.keys(Prisma.ModelName).filter((modelo) =>
      /transferencia/i.test(modelo),
    );
    expect(tablas).toEqual([]);
  });

  it('valida los datos y no toca sucursales de otra empresa', async () => {
    const res = await estado(suc.norte, 'no').expect(400);
    expect(res.body.message).toContain('Indicá si la sucursal queda activa');

    const otro = await registrar('otro');
    const otraEmpresa = await crearEmpresa(otro.token, 'Otra');
    const ajena = await prisma.sucursal.findFirstOrThrow({
      where: { negocioId: otraEmpresa },
    });
    await estado(ajena.id, false).expect(404);
    await principal(ajena.id).expect(404);
    await principal('no-es-un-id').expect(404);
    expect(await principales()).toEqual([suc.centro]);
    expect(
      await prisma.sucursal.findUniqueOrThrow({ where: { id: ajena.id } }),
    ).toMatchObject({ activa: true, esPrincipal: true });
  });
});
