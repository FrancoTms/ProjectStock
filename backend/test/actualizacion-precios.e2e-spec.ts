import { randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import type { ClaveRol } from './../src/permisos/catalogo.js';
import { cargarPlanes } from './../src/planes/cargar-planes.js';
import { ControlPlanService } from './../src/planes/control-plan.service.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { borrarEmpresas } from './borrar-empresas.js';
import { borrarUsuarios } from './borrar-usuarios.js';
import { verificarCorreo } from './verificar-correo.js';

describe('Actualización masiva de precios (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@actualizacion-precios-e2e.test';
  const SUFIJO = ' actualizacion-precios-e2e';
  const password = 'Segura123';
  const YERBA = { nombre: 'Yerba', unidadMedida: 'UNIDAD', precioVenta: 100 };

  let dueno: string;
  let negocioId: string;

  type Cambio = { antes: string | null; despues: string | null };
  type Fila = {
    id: string;
    nombre: string;
    problema: string | null;
    precio: Cambio;
    costo?: Cambio;
    margen?: Cambio;
    bajoCosto?: boolean;
    variantes: { id: string; variante: string; precio: Cambio }[];
  };
  type Revision = {
    huella: string;
    resumen: { actualizar: number; sinCambiar: number; bajoCosto: number };
    filas: Fila[];
  };

  const servidor = () => request(app.getHttpServer());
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
    return res.body.token as string;
  };
  const cambiarPlan = (id: string, codigo: string) =>
    prisma.suscripcion.update({
      where: { negocioId: id },
      data: { plan: { connect: { codigo } } },
    });
  const crearEmpresa = async (token: string, nombre: string) => {
    const res = await servidor()
      .post('/api/empresas')
      .set('Authorization', `Bearer ${token}`)
      .send({ nombre: `${nombre}${SUFIJO}`, plan: 'BASICO' })
      .expect(201);
    await cambiarPlan(res.body.id as string, 'COMPLETO');
    return res.body.id as string;
  };
  const conRol = async (clave: ClaveRol, datos: object = {}) => {
    const token = await registrar(clave.toLowerCase());
    const rol = await prisma.rol.findFirstOrThrow({
      where: { negocioId, clave },
    });
    await prisma.usuario.update({
      where: { email: `${clave.toLowerCase()}${DOMINIO}` },
      data: { negocioId, rolId: rol.id, ...datos },
    });
    return token;
  };
  const alta = async (datos: object = {}) => {
    const { body } = await servidor()
      .post('/api/productos')
      .set('Authorization', `Bearer ${dueno}`)
      .send({ ...YERBA, ...datos })
      .expect(201);
    return body as { id: string; variantes: { id: string }[] };
  };
  const historial = (productoId: string) =>
    prisma.historialPrecio.findMany({ where: { negocioId, productoId } });
  // Lo que se pide si no se indica otra cosa: 10 % más al precio de venta de todos.
  const AJUSTE = {
    alcance: 'FILTRO',
    que: 'PRECIO',
    tipo: 'PORCENTAJE',
    valor: 10,
    redondeo: 0,
    sentido: 'CERCANO',
  };
  const mandar = (ruta: string, datos: object, token = dueno) =>
    servidor()
      .post(`/api/productos/actualizacion-precios${ruta}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ ...AJUSTE, ...datos });
  const revisar = async (datos: object = {}, token = dueno) => {
    const { status, body } = await mandar('/revision', datos, token);
    expect(status, JSON.stringify(body)).toBe(200);
    return body as Revision;
  };
  const confirmar = async (datos: object = {}, token = dueno) => {
    const { huella } = await revisar(datos, token);
    return mandar('', { ...datos, huella }, token);
  };
  const actualizar = async (datos: object = {}, token = dueno) => {
    const { status, body } = await confirmar(datos, token);
    expect(status, JSON.stringify(body)).toBe(200);
    return body.actualizados as number;
  };
  const importes = async (id: string) => {
    const { precioCosto, precioVenta } =
      await prisma.producto.findUniqueOrThrow({ where: { id } });
    return [precioCosto && Number(precioCosto), Number(precioVenta)];
  };
  // Los precios nuevos de la vista previa, por nombre.
  const nuevos = ({ filas }: Revision) =>
    Object.fromEntries(filas.map((f) => [f.nombre, Number(f.precio.despues)]));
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
    await cargarPlanes(prisma);
  });

  beforeEach(async () => {
    await limpiar();
    dueno = await registrar('dueno');
    negocioId = await crearEmpresa(dueno, 'Almacén');
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  it('la vista previa muestra lo anterior y lo nuevo, y no guarda nada', async () => {
    const { id } = await alta({ precioCosto: 80 });
    await alta({ nombre: 'Azúcar', precioVenta: 33.35 });
    const revision = await revisar({ que: 'AMBOS' });
    expect(revision.resumen).toEqual({
      actualizar: 2,
      sinCambiar: 0,
      bajoCosto: 0,
    });
    expect(revision.filas).toMatchObject([
      {
        nombre: 'Azúcar',
        // Sin costo cargado, sigue sin costo.
        costo: { antes: null, despues: null },
        // 36,685: medio centavo sube.
        precio: { antes: '33.35', despues: '36.69' },
      },
      {
        id,
        problema: null,
        costo: { antes: '80', despues: '88' },
        precio: { antes: '100', despues: '110' },
        margen: { antes: '25', despues: '25' },
        bajoCosto: false,
      },
    ]);
    expect(await importes(id)).toEqual([80, 100]);
    expect(await historial(id)).toEqual([]);
  });

  it('actualiza el costo, el precio o ambos, y lo deja en el historial', async () => {
    const { id } = await alta({ precioCosto: 80 });
    expect(await actualizar()).toBe(1);
    expect(await importes(id)).toEqual([80, 110]);
    await actualizar({ que: 'COSTO', tipo: 'MONTO', valor: -5.5 });
    expect(await importes(id)).toEqual([74.5, 110]);
    await actualizar({ que: 'AMBOS', tipo: 'MONTO', valor: 20 });
    expect(await importes(id)).toEqual([94.5, 130]);

    const cambios = await historial(id);
    expect(cambios).toHaveLength(3);
    expect(cambios.every((c) => c.origen === 'MASIVO')).toBe(true);
    expect(cambios.every((c) => c.autor === 'dueno')).toBe(true);
    const ultimo = cambios.find((c) => Number(c.precioNuevo) === 130)!;
    expect(ultimo).toMatchObject({ usuarioId: expect.any(String) });
    expect([ultimo.costoAnterior, ultimo.costoNuevo].map(Number)).toEqual([
      74.5, 94.5,
    ]);
  });

  it.each([
    [0, 'CERCANO', 112.2],
    [1, 'CERCANO', 112],
    [10, 'CERCANO', 110],
    [10, 'ARRIBA', 120],
    [50, 'ABAJO', 100],
    [100, 'ARRIBA', 200],
  ])('redondea a %s hacia %s', async (redondeo, sentido, esperado) => {
    const { id } = await alta({ precioVenta: 102, precioCosto: 51 });
    await actualizar({ que: 'AMBOS', redondeo, sentido });
    // El costo queda con sus centavos.
    expect(await importes(id)).toEqual([56.1, esperado]);
  });

  it('un precio que ya es múltiplo no sube al redondear hacia arriba', async () => {
    await alta({ precioVenta: 100 });
    expect(nuevos(await revisar({ redondeo: 10, sentido: 'ARRIBA' }))).toEqual({
      Yerba: 110,
    });
  });

  it('filtra por categoría, con sus subcategorías, y por marca', async () => {
    const categoria = async (nombre: string, categoriaPadreId?: string) => {
      const { body } = await servidor()
        .post('/api/categorias')
        .set('Authorization', `Bearer ${dueno}`)
        .send({ nombre, categoriaPadreId })
        .expect(201);
      return body.id as string;
    };
    const bebidas = await categoria('Bebidas');
    const gaseosas = await categoria('Gaseosas', bebidas);
    await alta({ nombre: 'Agua', categoriaId: bebidas, marca: 'Sur' });
    const cola = await alta({
      nombre: 'Cola',
      categoriaId: gaseosas,
      marca: 'Norte',
    });
    const yerba = await alta({ marca: 'Norte' });
    const norte = await prisma.marca.findFirstOrThrow({
      where: { negocioId, nombre: 'Norte' },
    });

    const nombres = async (datos: object) =>
      Object.keys(nuevos(await revisar(datos)));
    expect(await nombres({ categoriaId: bebidas })).toEqual(['Agua', 'Cola']);
    expect(await nombres({ categoriaId: gaseosas })).toEqual(['Cola']);
    expect(await nombres({ marcaId: norte.id })).toEqual(['Cola', 'Yerba']);
    expect(await nombres({ excluidos: [cola.id] })).toEqual(['Agua', 'Yerba']);

    await actualizar({ categoriaId: bebidas, marcaId: norte.id });
    expect(await importes(cola.id)).toEqual([null, 110]);
    expect(await importes(yerba.id)).toEqual([null, 100]);
  });

  it('con una selección, cambia solo esos', async () => {
    const yerba = await alta();
    const azucar = await alta({ nombre: 'Azúcar' });
    await actualizar({ alcance: 'SELECCION', productoIds: [azucar.id] });
    expect(await importes(azucar.id)).toEqual([null, 110]);
    expect(await importes(yerba.id)).toEqual([null, 100]);
  });

  it('los inactivos no se actualizan', async () => {
    const { id } = await alta();
    await prisma.producto.update({ where: { id }, data: { activo: false } });
    expect((await revisar()).filas).toEqual([]);
    const elegido = { alcance: 'SELECCION', productoIds: [id] };
    expect((await revisar(elegido)).filas).toEqual([]);
    expect((await confirmar(elegido)).status).toBe(400);
  });

  it('las variantes siguen al producto, y las que tienen precio propio cambian el suyo', async () => {
    const { id, variantes } = await alta({
      nombre: 'Remera',
      precioCosto: 50,
      variantes: {
        atributos: ['Talle'],
        combinaciones: [
          { valores: ['M'] },
          { valores: ['XL'], precioVenta: 200 },
        ],
      },
    });
    const { filas } = await revisar({ que: 'AMBOS' });
    expect(filas).toMatchObject([
      {
        nombre: 'Remera',
        precio: { antes: '100', despues: '110' },
        variantes: [
          { variante: 'XL', precio: { antes: '200', despues: '220' } },
        ],
      },
    ]);
    await actualizar({ que: 'AMBOS' });
    expect(await importes(id)).toEqual([55, 110]);
    expect(await importes(variantes[0].id)).toEqual([55, 110]);
    expect(await importes(variantes[1].id)).toEqual([55, 220]);
    // La que sigue al producto no se guarda aparte.
    expect(await historial(id)).toHaveLength(1);
    expect(await historial(variantes[0].id)).toHaveLength(0);
    expect(await historial(variantes[1].id)).toHaveLength(1);
  });

  it('deja afuera los que no se pueden cambiar y dice por qué', async () => {
    await alta({ nombre: 'Caramelo', precioVenta: 4, precioCosto: 2 });
    const yerba = await alta();
    const problemas = async (datos: object) =>
      Object.fromEntries(
        (await revisar(datos)).filas.map((f) => [f.nombre, f.problema]),
      );
    expect(await problemas({ que: 'COSTO' })).toEqual({
      Caramelo: null,
      Yerba: 'No tiene un costo cargado',
    });
    expect(await problemas({ tipo: 'MONTO', valor: -10 })).toEqual({
      Caramelo: 'El precio quedaría por debajo de 0',
      Yerba: null,
    });
    expect(await problemas({ que: 'AMBOS', tipo: 'MONTO', valor: -3 })).toEqual(
      { Caramelo: 'El costo quedaría por debajo de 0', Yerba: null },
    );
    expect(await problemas({ redondeo: 100 })).toEqual({
      Caramelo: 'El precio quedaría en 0',
      Yerba: 'Queda igual',
    });
    expect(await actualizar({ tipo: 'MONTO', valor: -10 })).toBe(1);
    expect(await importes(yerba.id)).toEqual([null, 90]);
  });

  it('pide confirmar los que quedan por debajo del costo', async () => {
    const { id } = await alta({ precioCosto: 95 });
    const suba = { que: 'COSTO', valor: 20 };
    expect((await revisar(suba)).resumen.bajoCosto).toBe(1);
    const rechazo = await confirmar(suba);
    expect(rechazo.status).toBe(409);
    expect(rechazo.body.codigo).toBe('PRECIO_BAJO_COSTO');
    expect(await importes(id)).toEqual([95, 100]);

    const { huella } = await revisar(suba);
    await mandar('', { ...suba, huella, aunqueBajoCosto: true }).expect(200);
    expect(await importes(id)).toEqual([114, 100]);
  });

  it('si un producto cambió después de la vista previa, no actualiza ninguno', async () => {
    const yerba = await alta();
    const azucar = await alta({ nombre: 'Azúcar' });
    const { huella } = await revisar();
    await prisma.producto.update({
      where: { id: azucar.id },
      data: { precioVenta: 150 },
    });
    const res = await mandar('', { huella }).expect(409);
    expect(res.body.codigo).toBe('PRECIOS_CAMBIARON');
    // Tampoco con otro ajuste que el que se vio.
    const otra = await revisar();
    await mandar('', { huella: otra.huella, valor: 20 }).expect(409);
    expect(await importes(yerba.id)).toEqual([null, 100]);
    expect(await historial(yerba.id)).toEqual([]);
  });

  it('confirmar dos veces la misma vista previa no aumenta dos veces', async () => {
    const { id } = await alta();
    const { huella } = await revisar();
    const respuestas = await Promise.all([
      mandar('', { huella }),
      mandar('', { huella }),
    ]);
    expect(respuestas.map((r) => r.status).toSorted((a, b) => a - b)).toEqual([
      200, 409,
    ]);
    expect(await importes(id)).toEqual([null, 110]);
  });

  it('si falla uno a mitad de camino, no cambia ninguno', async () => {
    const productos = [await alta({ nombre: 'Azúcar' }), await alta()];
    const { huella } = await revisar();
    // Falla al final, cuando ya se guardó todo.
    const control = app.get(ControlPlanService);
    const conCupo = control.conCupo.bind(control);
    vi.spyOn(control, 'conCupo').mockImplementationOnce(
      (id, recursos, operacion, timeout) =>
        conCupo(
          id,
          recursos,
          async (tx) => {
            await operacion(tx);
            throw new Error('falló');
          },
          timeout,
        ),
    );
    await mandar('', { huella }).expect(500);
    for (const { id } of productos) {
      expect(await importes(id)).toEqual([null, 100]);
    }
    expect(
      await prisma.auditoria.count({
        where: { negocioId, accion: 'producto.actualizar_precios' },
      }),
    ).toBe(0);
  });

  it('avisa a quien tenía abierta la edición de un producto', async () => {
    const { id } = await alta();
    const { body } = await servidor()
      .get(`/api/productos/${id}`)
      .set('Authorization', `Bearer ${dueno}`)
      .expect(200);
    await actualizar();
    const res = await servidor()
      .patch(`/api/productos/${id}`)
      .set('Authorization', `Bearer ${dueno}`)
      .send({ ...YERBA, actualizadoEn: body.actualizadoEn })
      .expect(409);
    expect(res.body.codigo).toBe('PRODUCTO_CAMBIO');
  });

  it('queda en el registro de actividad, sin los costos', async () => {
    const { id } = await alta({ precioCosto: 80 });
    await actualizar({ que: 'AMBOS', valor: 12.5 });
    const registros = await prisma.auditoria.findMany({
      where: {
        negocioId,
        accion: { in: ['producto.actualizar_precios', 'producto.editar'] },
      },
    });
    const cambiosDe = (accion: string) =>
      registros.filter((r) => r.accion === accion);
    expect(cambiosDe('producto.actualizar_precios')).toMatchObject([
      {
        entidad: '1 producto',
        cambios: [
          {
            campo: 'preciosActualizados',
            despues: ['Costo', 'Precio de venta'],
          },
          { campo: 'aumento', despues: '12,5 %' },
        ],
      },
    ]);
    expect(cambiosDe('producto.editar')).toMatchObject([
      {
        entidadId: id,
        cambios: [{ campo: 'precioVenta', antes: 100, despues: 112.5 }],
      },
    ]);
  });

  it('pide permiso para cambiar precios y para ver costos', async () => {
    await alta({ precioCosto: 95 });
    const token = await conRol('EMPLEADO');
    const rol = await prisma.rol.findFirstOrThrow({
      where: { negocioId, clave: 'EMPLEADO' },
    });
    const dar = async (codigo: string) => {
      const permiso = await prisma.permiso.findUniqueOrThrow({
        where: { codigo },
      });
      await prisma.rolPermiso.create({
        data: { rolId: rol.id, permisoId: permiso.id, negocioId },
      });
    };
    const falta = async (que: string) => {
      const { status, body } = await mandar('/revision', { que }, token);
      return status === 403 ? (body.permiso as string) : null;
    };
    expect(await falta('PRECIO')).toBe('productos.editar');
    await dar('productos.editar');
    expect(await falta('PRECIO')).toBe('precios.editar');
    expect(await falta('COSTO')).toBe('costos.ver');
    await dar('precios.editar');
    expect(await falta('AMBOS')).toBe('costos.ver');

    // Sin ver los costos no se le dice que queda por debajo.
    const baja = { valor: -20 };
    const revision = await revisar(baja, token);
    expect(revision.resumen.bajoCosto).toBe(0);
    expect(revision.filas[0]).not.toHaveProperty('costo');
    expect(revision.filas[0]).not.toHaveProperty('margen');
    expect(revision.filas[0]).not.toHaveProperty('bajoCosto');
    expect(await actualizar(baja, token)).toBe(1);
  });

  it('necesita un plan que la incluya', async () => {
    await alta();
    await cambiarPlan(negocioId, 'BASICO');
    const res = await mandar('/revision', {}).expect(403);
    expect(res.body.codigo).toBe('FUNCION_NO_INCLUIDA');
    await cambiarPlan(negocioId, 'INTERMEDIO');
    await mandar('/revision', {}).expect(200);
  });

  it('no toca los productos de otra empresa', async () => {
    await alta();
    const otro = await registrar('otro');
    await crearEmpresa(otro, 'Otra');
    const { body: ajeno } = await servidor()
      .post('/api/productos')
      .set('Authorization', `Bearer ${otro}`)
      .send(YERBA)
      .expect(201);
    expect(
      (await revisar({ alcance: 'SELECCION', productoIds: [ajeno.id] })).filas,
    ).toEqual([]);
    expect(await actualizar()).toBe(1);
    expect(await importes(ajeno.id as string)).toEqual([null, 100]);
  });

  it.each([
    [{ valor: 0 }],
    [{ valor: 10.555 }],
    [{ valor: -100 }],
    [{ valor: 1001 }],
    [{ redondeo: 7 }],
    [{ sentido: 'OTRO' }],
    [{ que: 'IVA' }],
    [{ alcance: 'SELECCION' }],
    [{ alcance: 'SELECCION', productoIds: [] }],
    [{ categoriaId: 'x' }],
  ])('rechaza %j', async (datos) => {
    await mandar('/revision', datos).expect(400);
  });

  it('actualiza cientos de productos a la vez', async () => {
    await prisma.producto.createMany({
      data: Array.from({ length: 1200 }, (_, i) => ({
        id: randomUUID(),
        negocioId,
        sku: `M-${i}`,
        nombre: `Producto ${i}`,
        unidadMedida: 'UNIDAD' as const,
        precioVenta: 100,
        precioCosto: 50,
      })),
    });
    expect(await actualizar({ que: 'AMBOS' })).toBe(1200);
    expect(
      await prisma.producto.count({
        where: { negocioId, precioVenta: 110, precioCosto: 55 },
      }),
    ).toBe(1200);
    expect(await prisma.historialPrecio.count({ where: { negocioId } })).toBe(
      1200,
    );
  }, 60_000);
});
