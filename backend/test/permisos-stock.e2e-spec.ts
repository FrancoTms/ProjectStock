import {
  INestApplication,
  RequestMethod,
  type Type,
  ValidationPipe,
} from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { CategoriasController } from './../src/categorias/categorias.controller.js';
import { MarcasController } from './../src/marcas/marcas.controller.js';
import {
  PERMISOS,
  type ClaveRol,
  type CodigoPermiso,
} from './../src/permisos/catalogo.js';
import { cargarPlanes } from './../src/planes/cargar-planes.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { ActualizacionPreciosController } from './../src/productos/actualizacion-precios/actualizacion-precios.controller.js';
import { EtiquetasController } from './../src/productos/etiquetas/etiquetas.controller.js';
import { ImportacionProductosController } from './../src/productos/importacion/importacion.controller.js';
import { ProductosController } from './../src/productos/productos.controller.js';
import { MermasController } from './../src/stock/mermas.controller.js';
import { RecuentosController } from './../src/stock/recuentos.controller.js';
import { ReposicionController } from './../src/stock/reposicion.controller.js';
import { ReservasController } from './../src/stock/reservas.controller.js';
import { StockController } from './../src/stock/stock.controller.js';
import { TransferenciasController } from './../src/stock/transferencias.controller.js';
import { ValorizacionController } from './../src/stock/valorizacion.controller.js';
import { borrarEmpresas } from './borrar-empresas.js';
import { borrarUsuarios } from './borrar-usuarios.js';
import { verificarCorreo } from './verificar-correo.js';

const CONTROLADORES: Type[] = [
  ProductosController,
  ImportacionProductosController,
  ActualizacionPreciosController,
  EtiquetasController,
  CategoriasController,
  MarcasController,
  StockController,
  MermasController,
  TransferenciasController,
  RecuentosController,
  ValorizacionController,
  ReposicionController,
  ReservasController,
];

const VER: CodigoPermiso[] = ['productos.ver'];
const EDITAR: CodigoPermiso[] = ['productos.ver', 'productos.editar'];
const DESACTIVAR: CodigoPermiso[] = ['productos.ver', 'productos.desactivar'];
const CATEGORIAS: CodigoPermiso[] = ['productos.ver', 'categorias.gestionar'];
const VER_STOCK: CodigoPermiso[] = ['stock.ver'];
const AJUSTAR: CodigoPermiso[] = ['stock.ver', 'stock.ajustar'];
const TRANSFERIR: CodigoPermiso[] = ['stock.ver', 'stock.transferir'];
const RESERVAR: CodigoPermiso[] = ['stock.ver', 'stock.reservar'];
const CONTAR: CodigoPermiso[] = ['recuentos.hacer'];
const APROBAR: CodigoPermiso[] = ['recuentos.hacer', 'recuentos.aprobar'];
const VALORIZAR: CodigoPermiso[] = ['stock.reportes', 'costos.ver'];

// Qué permisos pide cada ruta del módulo. Los costos y los precios dependen de lo que
// se mande o se muestre: se prueban con cada pantalla.
const RUTAS: Record<string, CodigoPermiso[]> = {
  'GET productos': VER,
  'GET productos/exportacion': VER,
  'GET productos/por-codigo': VER,
  'POST productos': EDITAR,
  'GET productos/:id': VER,
  'GET productos/:id/detalle': VER,
  'GET productos/:id/movimientos': ['productos.ver', 'stock.ver'],
  'GET productos/:id/precios': ['productos.ver', 'costos.ver'],
  'PATCH productos/:id': EDITAR,
  'GET productos/:id/stock-restante': DESACTIVAR,
  'PATCH productos/:id/estado': DESACTIVAR,
  'POST productos/:id/presentaciones': EDITAR,
  'PATCH productos/:id/presentaciones/:presentacionId': EDITAR,
  'DELETE productos/:id/presentaciones/:presentacionId': EDITAR,
  'GET productos/:id/imagen': VER,
  'PUT productos/:id/imagen': EDITAR,
  'DELETE productos/:id/imagen': EDITAR,
  'GET productos/importacion/plantilla': EDITAR,
  'POST productos/importacion/revision': EDITAR,
  'POST productos/importacion': EDITAR,
  'POST productos/actualizacion-precios/revision': EDITAR,
  'POST productos/actualizacion-precios': EDITAR,
  'GET productos/etiquetas/productos': VER,
  'GET productos/etiquetas/por-codigo': VER,
  'POST productos/etiquetas/codigos': EDITAR,
  'POST productos/etiquetas/pdf': VER,
  'GET categorias': VER,
  'POST categorias': CATEGORIAS,
  'PATCH categorias/:id': CATEGORIAS,
  'POST categorias/:id/mover-productos': CATEGORIAS,
  'DELETE categorias/:id': CATEGORIAS,
  'GET marcas': VER,
  'PATCH marcas/:id': EDITAR,
  'DELETE marcas/:id': EDITAR,
  'GET stock': VER_STOCK,
  'GET stock/critico': VER_STOCK,
  'GET stock/alertas': VER_STOCK,
  'GET stock/por-llegar': VER_STOCK,
  'GET stock/lotes': VER_STOCK,
  'GET stock/vencimientos': VER_STOCK,
  'POST stock/lotes': AJUSTAR,
  'GET stock/movimientos': VER_STOCK,
  'GET stock/movimientos/usuarios': VER_STOCK,
  'GET stock/movimientos/excel': VER_STOCK,
  'POST stock/movimientos/:id/anulacion': AJUSTAR,
  'PUT stock/limites': AJUSTAR,
  'PUT stock/ubicacion': AJUSTAR,
  'GET stock/carga-inicial': AJUSTAR,
  'POST stock/carga-inicial': AJUSTAR,
  'POST stock/ajustes': AJUSTAR,
  'GET stock/presentaciones/:productoId': AJUSTAR,
  'GET stock/por-codigo': AJUSTAR,
  'POST stock/ajustes/varios': AJUSTAR,
  'GET stock/mermas': ['stock.reportes'],
  'GET stock/mermas/productos': AJUSTAR,
  'POST stock/mermas': AJUSTAR,
  'GET stock/transferencias': TRANSFERIR,
  'GET stock/transferencias/destinos': TRANSFERIR,
  'GET stock/transferencias/productos': TRANSFERIR,
  'GET stock/transferencias/por-codigo': TRANSFERIR,
  'POST stock/transferencias': TRANSFERIR,
  'GET stock/transferencias/:id': VER_STOCK,
  'PUT stock/transferencias/:id/fecha-estimada': TRANSFERIR,
  'POST stock/transferencias/:id/recepcion': TRANSFERIR,
  'POST stock/transferencias/:id/cancelacion': TRANSFERIR,
  'GET stock/recuentos': CONTAR,
  'GET stock/recuentos/opciones': CONTAR,
  'GET stock/recuentos/productos': CONTAR,
  'GET stock/recuentos/por-codigo': CONTAR,
  'POST stock/recuentos': CONTAR,
  'GET stock/recuentos/:id': CONTAR,
  'GET stock/recuentos/:id/productos': CONTAR,
  'POST stock/recuentos/:id/escaneos': CONTAR,
  'PUT stock/recuentos/:id/productos/:productoId': CONTAR,
  'POST stock/recuentos/:id/finalizacion': CONTAR,
  'POST stock/recuentos/:id/cancelacion': CONTAR,
  'POST stock/recuentos/:id/aprobacion': APROBAR,
  'POST stock/recuentos/:id/reconteo': APROBAR,
  'POST stock/recuentos/:id/descarte': APROBAR,
  'GET stock/valorizacion': VALORIZAR,
  'GET stock/valorizacion/aparte': VALORIZAR,
  'GET stock/valorizacion/excel': VALORIZAR,
  'GET stock/reposicion': VER_STOCK,
  'POST stock/reposicion/excel': VER_STOCK,
  'GET stock/reservas': VER_STOCK,
  'POST stock/reservas': RESERVAR,
  'POST stock/reservas/:id/cancelacion': RESERVAR,
};

const DE_STOCK = PERMISOS.filter((p) => p.modulo === 'Stock').map(
  (p) => p.codigo,
);
const INEXISTENTE = '00000000-0000-4000-8000-000000000000';

// Las que tienen los controladores.
const rutasReales = () =>
  CONTROLADORES.flatMap((controlador) => {
    const base = Reflect.getMetadata(PATH_METADATA, controlador) as string;
    const metodos = controlador.prototype as Record<string, object>;
    return Object.getOwnPropertyNames(metodos).flatMap((nombre) => {
      const metodo = Reflect.getMetadata(METHOD_METADATA, metodos[nombre]) as
        RequestMethod | undefined;
      if (metodo === undefined) return [];
      const ruta = Reflect.getMetadata(
        PATH_METADATA,
        metodos[nombre],
      ) as string;
      return `${RequestMethod[metodo]} ${ruta === '/' ? base : `${base}/${ruta}`}`;
    });
  });

describe('Permisos del módulo Stock (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@permisos-stock-e2e.test';
  const SUFIJO = ' permisos-stock-e2e';
  const password = 'Segura123';

  let dueno: string;
  let negocioId: string;
  const tokens = {} as Record<ClaveRol, string>;
  const roles = {} as Record<ClaveRol, string>;

  const pedir = (token: string, ruta: string) => {
    const [metodo, url] = ruta.split(' ');
    return request(app.getHttpServer())
      [metodo.toLowerCase() as 'get'](
        `/api/${url.replace(/:\w+/g, INEXISTENTE)}`,
      )
      .set('Authorization', `Bearer ${token}`);
  };
  // El permiso por el que se rechazó. null = pasó: sin datos o con un id que no existe,
  // responde otra cosa.
  const rechazo = async (token: string, ruta: string) => {
    const { status, body } = await pedir(token, ruta);
    if (status === 403 && body.codigo === 'SIN_PERMISO') {
      return body.permiso as CodigoPermiso;
    }
    expect(status, `${ruta} respondió ${status}`).not.toBe(401);
    expect(status, `${ruta} respondió ${status}`).toBeLessThan(500);
    return null;
  };
  const rechazadas = async (token: string) => {
    const lista: string[] = [];
    for (const ruta of Object.keys(RUTAS)) {
      if (await rechazo(token, ruta)) lista.push(ruta);
    }
    return lista;
  };
  const sinAlguno = (permisos: CodigoPermiso[]) =>
    Object.keys(RUTAS).filter((ruta) =>
      RUTAS[ruta].some((p) => !permisos.includes(p)),
    );
  const darPermisos = async (clave: ClaveRol, codigos: CodigoPermiso[]) => {
    const permisos = await prisma.permiso.findMany({
      where: { codigo: { in: codigos } },
    });
    await prisma.rolPermiso.deleteMany({ where: { rolId: roles[clave] } });
    await prisma.rolPermiso.createMany({
      data: permisos.map((p) => ({
        rolId: roles[clave],
        permisoId: p.id,
        negocioId,
      })),
    });
  };
  const cambiarPlan = (codigo: string) =>
    prisma.suscripcion.update({
      where: { negocioId },
      data: { plan: { connect: { codigo } } },
    });
  const registrar = async (nombre: string) => {
    const email = `${nombre}${DOMINIO}`;
    await request(app.getHttpServer())
      .post('/api/auth/registro')
      .send({ nombre, email, password })
      .expect(201);
    await verificarCorreo(prisma, email);
    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email, password })
      .expect(200);
    return res.body.token as string;
  };
  const limpiar = async () => {
    await borrarUsuarios(prisma, { email: { endsWith: DOMINIO } });
    await borrarEmpresas(prisma, { nombre: { endsWith: SUFIJO } });
  };

  // Ningún pedido llega a guardar nada: alcanza con preparar todo una vez.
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
    await cargarPlanes(prisma);
    await limpiar();

    dueno = await registrar('dueno');
    const empresa = await request(app.getHttpServer())
      .post('/api/empresas')
      .set('Authorization', `Bearer ${dueno}`)
      .send({ nombre: `Kiosco${SUFIJO}`, plan: 'BASICO' })
      .expect(201);
    negocioId = empresa.body.id;
    for (const { clave, id } of await prisma.rol.findMany({
      where: { negocioId },
    })) {
      roles[clave as ClaveRol] = id;
    }
    for (const clave of ['ENCARGADO', 'EMPLEADO'] as const) {
      tokens[clave] = await registrar(clave.toLowerCase());
      await prisma.usuario.update({
        where: { email: `${clave.toLowerCase()}${DOMINIO}` },
        data: { negocioId, rolId: roles[clave] },
      });
    }
  }, 60_000);

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  // Los valores por defecto van primero: después se cambian los permisos.
  it('en Básico, el único usuario tiene todos los permisos', async () => {
    expect(await rechazadas(dueno)).toEqual([]);
  });

  it('en Intermedio, el empleado por defecto solo consulta productos y stock', async () => {
    await cambiarPlan('INTERMEDIO');
    expect(await rechazadas(tokens.EMPLEADO)).toEqual(
      sinAlguno(['productos.ver', 'stock.ver']),
    );
  });

  it('en Completo, el encargado por defecto además opera', async () => {
    await cambiarPlan('COMPLETO');
    expect(await rechazadas(tokens.ENCARGADO)).toEqual(
      sinAlguno(
        DE_STOCK.filter(
          (p) => !['productos.desactivar', 'categorias.gestionar'].includes(p),
        ),
      ),
    );
  });

  // Si falla, agregá la ruta nueva a RUTAS con los permisos que pide.
  it('controla todas las rutas del módulo', () => {
    expect(rutasReales().toSorted()).toEqual(Object.keys(RUTAS).toSorted());
  });

  it('sin permisos de Stock, el servidor rechaza todas', async () => {
    await cambiarPlan('COMPLETO');
    await darPermisos('EMPLEADO', ['clientes.ver']);
    expect(await rechazadas(tokens.EMPLEADO)).toEqual(Object.keys(RUTAS));
  });

  it.each(DE_STOCK)(
    'con todos menos %s, rechaza solo lo que lo pide',
    async (permiso) => {
      await cambiarPlan('COMPLETO');
      await darPermisos(
        'EMPLEADO',
        DE_STOCK.filter((p) => p !== permiso),
      );
      for (const [ruta, permisos] of Object.entries(RUTAS)) {
        expect(await rechazo(tokens.EMPLEADO, ruta), ruta).toBe(
          permisos.includes(permiso) ? permiso : null,
        );
      }
    },
  );
});
