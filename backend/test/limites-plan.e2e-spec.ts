import {
  CanActivate,
  Controller,
  ForbiddenException,
  Get,
  INestApplication,
  Module,
  UseGuards,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { cargarPlanes } from './../src/planes/cargar-planes.js';
import { CATALOGO_PLANES } from './../src/planes/catalogo.js';
import {
  ControlPlanService,
  type Recurso,
} from './../src/planes/control-plan.service.js';
import { PlanesModule } from './../src/planes/planes.module.js';
import { RequiereFuncion } from './../src/planes/requiere-funcion.decorator.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { borrarEmpresas } from './borrar-empresas.js';
import { borrarUsuarios } from './borrar-usuarios.js';
import { verificarCorreo } from './verificar-correo.js';

class SinPermisoGuard implements CanActivate {
  canActivate(): boolean {
    throw new ForbiddenException('Tu rol no tiene permiso');
  }
}

// Todavía no hay módulos que usen el control: estas rutas ocupan su lugar.
@Controller('prueba-plan')
class PruebaController {
  @RequiereFuncion('FACTURACION_ELECTRONICA')
  @Get('facturar')
  facturar() {
    return { ok: true };
  }

  @RequiereFuncion('FACTURACION_ELECTRONICA')
  @UseGuards(SinPermisoGuard)
  @Get('sin-permiso')
  sinPermiso() {
    return { ok: true };
  }
}

@RequiereFuncion('INVITACIONES')
@Controller('prueba-plan-doble')
class PruebaDobleController {
  @RequiereFuncion('FACTURACION_ELECTRONICA')
  @Get()
  ambas() {
    return { ok: true };
  }
}

@Module({
  imports: [PlanesModule],
  controllers: [PruebaController, PruebaDobleController],
})
class PruebaModule {}

describe('Control de límites y funciones por plan (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let control: ControlPlanService;
  let token: string;
  let negocioId: string;

  const DOMINIO = '@limites-e2e.test';
  const email = `ana${DOMINIO}`;
  const password = 'Segura123';
  const NOMBRE = 'Ferretería límites e2e';
  const PLAN_PRUEBA = 'PRUEBA_LIMITES_E2E';

  const servidor = () => request(app.getHttpServer());
  const pedir = (ruta: string) =>
    servidor().get(`/api/${ruta}`).set('Authorization', `Bearer ${token}`);
  const usarPlan = (codigo: string) =>
    prisma.suscripcion.update({
      where: { negocioId },
      data: { plan: { connect: { codigo } } },
    });
  const crearUsuario = (nombre: string, { esAdministrador = false } = {}) => {
    const recursos: Recurso[] = esAdministrador
      ? ['usuarios', 'administradores']
      : ['usuarios'];
    return control.conCupo(negocioId, recursos, async (tx) => {
      const rol = await tx.rol.findFirstOrThrow({
        where: { negocioId, esAdministrador },
      });
      return tx.usuario.create({
        data: {
          nombre,
          email: `${nombre}${DOMINIO}`,
          passwordHash: '-',
          negocioId,
          rolId: rol.id,
        },
      });
    });
  };
  const crearSucursal = (nombre: string) =>
    control.conCupo(negocioId, ['sucursales'], (tx) =>
      tx.sucursal.create({ data: { nombre, negocioId } }),
    );
  const limpiar = async () => {
    await borrarUsuarios(prisma, { email: { endsWith: DOMINIO } });
    await borrarEmpresas(prisma, { nombre: NOMBRE });
    await prisma.plan.deleteMany({ where: { codigo: PLAN_PRUEBA } });
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule, PruebaModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    prisma = app.get(PrismaService);
    control = app.get(ControlPlanService, { strict: false });
    await cargarPlanes(prisma);
  });

  beforeEach(async () => {
    await limpiar();
    await servidor()
      .post('/api/auth/registro')
      .send({ nombre: 'Ana', email, password })
      .expect(201);
    await verificarCorreo(prisma, email);
    token = (
      await servidor()
        .post('/api/auth/login')
        .send({ email, password })
        .expect(200)
    ).body.token;
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  it('sin sesión responde 401 y sin empresa, 403', async () => {
    await servidor().get('/api/prueba-plan/facturar').expect(401);
    const res = await pedir('prueba-plan/facturar').expect(403);
    expect(res.body.codigo).toBe('SIN_EMPRESA');
  });

  describe('con empresa', () => {
    beforeEach(async () => {
      const res = await servidor()
        .post('/api/empresas')
        .set('Authorization', `Bearer ${token}`)
        .send({ nombre: NOMBRE, plan: 'BASICO' })
        .expect(201);
      negocioId = res.body.id;
    });

    it('rechaza una función que el plan no incluye e indica cuál la incluye', async () => {
      const res = await pedir('prueba-plan/facturar').expect(403);
      expect(res.body).toEqual({
        statusCode: 403,
        error: 'Forbidden',
        codigo: 'FUNCION_NO_INCLUIDA',
        message:
          'Tu plan Básico no incluye la facturación electrónica. Disponible desde el plan Intermedio.',
        funcion: 'FACTURACION_ELECTRONICA',
        planActual: { codigo: 'BASICO', nombre: 'Básico' },
        planRequerido: { codigo: 'INTERMEDIO', nombre: 'Intermedio' },
      });
    });

    it('un cambio de plan rige de inmediato', async () => {
      await pedir('prueba-plan/facturar').expect(403);
      await usarPlan('INTERMEDIO');
      await pedir('prueba-plan/facturar').expect(200);
      await usarPlan('BASICO');
      await pedir('prueba-plan/facturar').expect(403);
    });

    it('tener el plan no alcanza sin el permiso', async () => {
      await usarPlan('INTERMEDIO');
      const res = await pedir('prueba-plan/sin-permiso').expect(403);
      expect(res.body.message).toBe('Tu rol no tiene permiso');
    });

    it('exige la función del controlador y también la de la ruta', async () => {
      await usarPlan('INTERMEDIO');
      const res = await pedir('prueba-plan-doble').expect(403);
      expect(res.body.funcion).toBe('INVITACIONES');
      await usarPlan('COMPLETO');
      await pedir('prueba-plan-doble').expect(200);
    });

    it('las funciones y los límites salen de la base, no del código', async () => {
      await prisma.plan.create({
        data: {
          codigo: PLAN_PRUEBA,
          nombre: 'Prueba',
          usuariosDescripcion: '-',
          maxUsuarios: 3,
          maxAdministradores: 1,
          maxSucursales: 2,
          caracteristicas: [],
          funciones: ['FACTURACION_ELECTRONICA'],
          orden: 99,
          activo: false,
        },
      });
      await usarPlan(PLAN_PRUEBA);
      await pedir('prueba-plan/facturar').expect(200);
      await crearSucursal('Norte');
      await expect(crearSucursal('Sur')).rejects.toMatchObject({
        response: { recurso: 'sucursales', limite: 2, usados: 2 },
      });
    });

    it('Básico no admite otro usuario y muestra el límite', async () => {
      await expect(crearUsuario('beto')).rejects.toMatchObject({
        status: 403,
        response: {
          codigo: 'LIMITE_ALCANZADO',
          message:
            'Tu plan Básico permite hasta 1 usuario y ya llegaste al límite. Para sumar más, pasá al plan Intermedio.',
          recurso: 'usuarios',
          limite: 1,
          usados: 1,
          planRequerido: { codigo: 'INTERMEDIO', nombre: 'Intermedio' },
        },
      });
      expect(await prisma.usuario.count({ where: { negocioId } })).toBe(1);
    });

    it('Intermedio admite un empleado, pero no otro administrador', async () => {
      await usarPlan('INTERMEDIO');
      await expect(
        crearUsuario('admin', { esAdministrador: true }),
      ).rejects.toMatchObject({
        response: {
          recurso: 'administradores',
          limite: 1,
          planRequerido: { codigo: 'COMPLETO' },
        },
      });
      await crearUsuario('beto');
      await expect(crearUsuario('caro')).rejects.toMatchObject({
        response: { recurso: 'usuarios', limite: 2, usados: 2 },
      });
    });

    it('los usuarios desactivados no cuentan', async () => {
      await usarPlan('INTERMEDIO');
      const beto = await crearUsuario('beto');
      await prisma.usuario.update({
        where: { id: beto.id },
        data: { activo: false },
      });
      await crearUsuario('caro');
    });

    it('la sucursal extra necesita el plan Completo', async () => {
      await usarPlan('INTERMEDIO');
      await expect(crearSucursal('Norte')).rejects.toMatchObject({
        response: {
          recurso: 'sucursales',
          limite: 1,
          planRequerido: { codigo: 'COMPLETO' },
        },
      });
      await usarPlan('COMPLETO');
      await crearSucursal('Norte');
      await crearSucursal('Sur');
      await crearUsuario('admin', { esAdministrador: true });
    });

    it('con varias altas a la vez no se supera el límite', async () => {
      await usarPlan('INTERMEDIO');
      const altas = await Promise.allSettled(
        ['beto', 'caro', 'dani', 'eli'].map((nombre) => crearUsuario(nombre)),
      );
      expect(altas.filter((a) => a.status === 'fulfilled')).toHaveLength(1);
      for (const alta of altas) {
        if (alta.status === 'rejected') {
          expect(alta.reason).toMatchObject({
            response: { codigo: 'LIMITE_ALCANZADO' },
          });
        }
      }
    });

    it('si la operación falla, no queda nada a medio crear', async () => {
      await usarPlan('COMPLETO');
      await expect(
        control.conCupo(negocioId, ['sucursales'], async (tx) => {
          await tx.sucursal.create({ data: { nombre: 'Norte', negocioId } });
          throw new Error('falla');
        }),
      ).rejects.toThrow('falla');
      expect(await prisma.sucursal.count({ where: { negocioId } })).toBe(1);
    });
  });

  it('cada plan incluye todo lo del anterior', () => {
    const [basico, intermedio, completo] = CATALOGO_PLANES.map(
      (plan) => plan.funciones,
    );
    expect(intermedio).toEqual(expect.arrayContaining(basico));
    expect(completo).toEqual(expect.arrayContaining(intermedio));
  });
});
