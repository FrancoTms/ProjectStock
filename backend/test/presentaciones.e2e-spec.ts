import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { cargarPlanes } from './../src/planes/cargar-planes.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { borrarEmpresas } from './borrar-empresas.js';
import { borrarUsuarios } from './borrar-usuarios.js';
import { verificarCorreo } from './verificar-correo.js';

type Presentacion = {
  id: string;
  nombre: string;
  unidades: string;
  codigoBarras: string | null;
};
type Producto = { id: string; variantes: { id: string }[] };

describe('Presentaciones: compra por bulto y venta por unidad (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@presentaciones-e2e.test';
  const SUFIJO = ' presentaciones-e2e';
  const password = 'Segura123';
  const CAJA = { nombre: 'Caja', unidades: 12 };

  let dueno: string;
  let negocioId: string;
  let central: string;

  const pedir = (
    metodo: 'get' | 'post' | 'patch' | 'delete' | 'put',
    ruta: string,
    datos?: object,
    token = dueno,
  ) =>
    request(app.getHttpServer())
      [metodo](`/api${ruta}`)
      .set('Authorization', `Bearer ${token}`)
      .send(datos);
  const crear = async (nombre: string, datos: object = {}) =>
    (
      await pedir('post', '/productos', {
        nombre,
        unidadMedida: 'UNIDAD',
        precioVenta: 100,
        ...datos,
      }).expect(201)
    ).body as Producto;
  const conTalles = () =>
    crear('Remera', {
      variantes: {
        atributos: ['Talle'],
        combinaciones: [{ valores: ['S'] }, { valores: ['M'] }],
      },
    });
  const definir = async (productoId: string, datos: object = CAJA) =>
    (
      await pedir(
        'post',
        `/productos/${productoId}/presentaciones`,
        datos,
      ).expect(201)
    ).body as Presentacion[];
  const cambiar = (productoId: string, id: string, datos: object) =>
    pedir('patch', `/productos/${productoId}/presentaciones/${id}`, datos);
  const deBulto = ({ id, unidades }: Presentacion) => ({
    presentacionId: id,
    unidades: Number(unidades),
  });
  const stockDe = async (productoId: string) =>
    Number(
      (
        await prisma.stock.findUniqueOrThrow({
          where: { productoId_sucursalId: { productoId, sucursalId: central } },
        })
      ).cantidad,
    );
  const ajustar = async (
    productoId: string,
    cantidad: number,
    bulto?: object,
    operacion = 'SUMAR',
  ) =>
    pedir('post', '/stock/ajustes', {
      sucursalId: central,
      productoId,
      operacion,
      cantidad,
      bulto,
      motivo: 'OTRO',
      stockActual: await stockDe(productoId),
    });
  const cargar = (productoId: string, cantidad: number, bulto?: object) =>
    pedir('post', '/stock/carga-inicial', {
      sucursalId: central,
      productos: [{ productoId, cantidad, bulto }],
    });
  const movimientos = async () =>
    (await pedir('get', '/stock/movimientos').expect(200)).body.movimientos.map(
      (m: {
        cantidad: string;
        bultos: number | null;
        presentacion: string | null;
      }) => [Number(m.cantidad), m.bultos, m.presentacion],
    );
  const editar = async (id: string, datos: object) => {
    const { body } = await pedir('get', `/productos/${id}`).expect(200);
    return pedir('patch', `/productos/${id}`, {
      nombre: body.nombre,
      unidadMedida: body.unidadMedida,
      precioVenta: Number(body.precioVenta),
      actualizadoEn: body.actualizadoEn,
      ...datos,
    });
  };
  const cambiarPlan = (codigo: string) =>
    prisma.suscripcion.update({
      where: { negocioId },
      data: { plan: { connect: { codigo } } },
    });
  const conEmpresa = async (nombre: string) => {
    const email = `${nombre}${DOMINIO}`;
    const servidor = request(app.getHttpServer());
    await servidor
      .post('/api/auth/registro')
      .send({ nombre, email, password })
      .expect(201);
    await verificarCorreo(prisma, email);
    const { body } = await servidor
      .post('/api/auth/login')
      .send({ email, password })
      .expect(200);
    const token = body.token as string;
    const empresa = await pedir(
      'post',
      '/empresas',
      { nombre: `${nombre}${SUFIJO}`, plan: 'BASICO' },
      token,
    ).expect(201);
    return { token, id: empresa.body.id as string };
  };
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
    ({ token: dueno, id: negocioId } = await conEmpresa('dueno'));
    await cambiarPlan('INTERMEDIO');
    ({ id: central } = await prisma.sucursal.findFirstOrThrow({
      where: { negocioId },
    }));
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  describe('ingresar por bulto', () => {
    it('convierte los bultos a unidades y guarda cómo se cargó', async () => {
      const { id } = await crear('Gaseosa');
      const [caja] = await definir(id);

      await cargar(id, 2, deBulto(caja)).expect(204);
      expect(await stockDe(id)).toBe(24);
      const res = await ajustar(id, 3, deBulto(caja));
      expect(res.body).toEqual({ stock: '60', enNegativo: false });
      await ajustar(id, 5);
      await ajustar(id, 1, deBulto(caja), 'RESTAR');
      expect(await stockDe(id)).toBe(53);
      // Lo que se movió fueron 5 cajas menos 7 unidades: no son bultos enteros.
      await ajustar(id, 5, deBulto(caja), 'FIJAR');

      expect(await movimientos()).toEqual([
        [7, null, null],
        [-12, 1, 'Caja x 12'],
        [5, null, null],
        [36, 3, 'Caja x 12'],
        [24, 2, 'Caja x 12'],
      ]);
      const detalle = await pedir('get', `/productos/${id}/movimientos`);
      expect(detalle.body.movimientos[4]).toMatchObject({
        cantidad: '24',
        bultos: 2,
        presentacion: 'Caja x 12',
      });
    });

    it('acepta bultos con decimales en lo que va por peso', async () => {
      const { id } = await crear('Harina', { unidadMedida: 'KG' });
      const [bolsa] = await definir(id, { nombre: 'Bolsa', unidades: 0.1 });
      await cargar(id, 3, deBulto(bolsa)).expect(204);
      expect(await stockDe(id)).toBe(0.3);
      expect(await movimientos()).toEqual([[0.3, 3, 'Bolsa x 0,1 kg']]);
    });

    it('cambiar la equivalencia o quitarla no altera lo anterior', async () => {
      const { id } = await crear('Gaseosa');
      const [caja] = await definir(id);
      await cargar(id, 2, deBulto(caja)).expect(204);

      const res = await cambiar(id, caja.id, { nombre: 'Caja', unidades: 24 });
      expect(res.status).toBe(200);
      expect(await stockDe(id)).toBe(24);
      expect(await movimientos()).toEqual([[24, 2, 'Caja x 12']]);

      await ajustar(id, 1, deBulto(res.body[0]));
      await pedir(
        'delete',
        `/productos/${id}/presentaciones/${caja.id}`,
      ).expect(200);
      expect(await stockDe(id)).toBe(48);
      expect(await movimientos()).toEqual([
        [24, 1, 'Caja x 24'],
        [24, 2, 'Caja x 12'],
      ]);
    });

    it('rechaza una presentación que cambió, se quitó o es de otro producto', async () => {
      const { id } = await crear('Gaseosa');
      const otro = await crear('Agua');
      const [caja] = await definir(id);
      const vieja = deBulto(caja);
      expect((await ajustar(otro.id, 1, vieja)).body.codigo).toBe(
        'PRESENTACION_CAMBIO',
      );
      await cambiar(id, caja.id, { nombre: 'Caja', unidades: 24 });
      expect((await ajustar(id, 1, vieja)).body.codigo).toBe(
        'PRESENTACION_CAMBIO',
      );
      // La pantalla borra lo que se escribió de ese producto.
      expect((await cargar(id, 1, vieja).expect(409)).body.productoId).toBe(id);
      await pedir('delete', `/productos/${id}/presentaciones/${caja.id}`);
      expect((await ajustar(id, 1, { ...vieja, unidades: 24 })).status).toBe(
        409,
      );
      expect(await movimientos()).toEqual([]);
    });

    it('rechaza medio bulto o una cantidad que no entra', async () => {
      const { id } = await crear('Gaseosa');
      const [caja] = await definir(id);
      for (const cantidad of [0.5, 999_999_999]) {
        expect((await ajustar(id, cantidad, deBulto(caja))).status).toBe(400);
        expect((await cargar(id, cantidad, deBulto(caja))).status).toBe(400);
      }
      expect(await stockDe(id)).toBe(0);
    });

    it('la carga inicial trae las presentaciones de cada producto', async () => {
      const { id } = await crear('Gaseosa');
      const presentaciones = await definir(id);
      const { body } = await pedir(
        'get',
        `/stock/carga-inicial?sucursalId=${central}`,
      ).expect(200);
      expect(body.productos[0]).toMatchObject({ id, presentaciones });
    });
  });

  describe('código de barras del bulto', () => {
    it('al escanearlo suma lo que trae', async () => {
      const { id } = await crear('Gaseosa', { codigosBarras: ['UNA-1'] });
      await definir(id, { ...CAJA, codigoBarras: 'CAJA-1' });
      const escanear = async (codigo: string) =>
        (
          await pedir(
            'get',
            `/stock/por-codigo?codigo=${codigo}&sucursalId=${central}`,
          ).expect(200)
        ).body;
      expect(await escanear('CAJA-1')).toMatchObject({
        id,
        unidades: '12',
        presentacion: 'Caja x 12',
      });
      expect(await escanear('UNA-1')).toMatchObject({
        id,
        unidades: '1',
        presentacion: null,
      });
      const { body } = await pedir(
        'get',
        '/productos/por-codigo?codigo=caja-1',
      );
      expect(body).toEqual({ id });

      const recuento = await pedir('post', '/stock/recuentos', {
        sucursalId: central,
        alcance: 'TOTAL',
      }).expect(201);
      const contar = async (codigo: string) =>
        (
          await pedir('post', `/stock/recuentos/${recuento.body.id}/escaneos`, {
            codigo,
          })
        ).body;
      await contar('UNA-1');
      expect(await contar('CAJA-1')).toMatchObject({
        producto: { contado: '13' },
        presentacion: 'Caja x 12',
      });
    });

    it('no se repite, ni en el mismo producto ni en otro activo', async () => {
      const { id } = await crear('Gaseosa', { codigosBarras: ['UNA-1'] });
      const otro = await crear('Agua', { codigosBarras: ['AGUA-1'] });
      const [caja] = await definir(id, { ...CAJA, codigoBarras: 'CAJA-1' });
      const pack = { nombre: 'Pack', unidades: 6 };
      for (const codigoBarras of ['UNA-1', 'agua-1', 'CAJA-1']) {
        const res = await pedir('post', `/productos/${id}/presentaciones`, {
          ...pack,
          codigoBarras,
        });
        expect(res.body.codigo, codigoBarras).toBe('CODIGO_BARRAS_REPETIDO');
      }
      const suelto = await editar(id, { codigosBarras: ['UNA-1', 'caja-1'] });
      expect(suelto.body).toMatchObject({
        codigo: 'CODIGO_BARRAS_REPETIDO',
        message: 'El código de barras CAJA-1 ya lo usa "Gaseosa" en Caja x 12',
      });
      const ajeno = await editar(otro.id, { codigosBarras: ['CAJA-1'] });
      expect(ajeno.body.codigo).toBe('CODIGO_BARRAS_REPETIDO');

      // El propio se conserva, se cambia o se quita.
      for (const codigoBarras of ['CAJA-1', 'caja-1', 'CAJA-2', null]) {
        const res = await cambiar(id, caja.id, { ...CAJA, codigoBarras });
        expect(res.status).toBe(200);
        expect(res.body).toEqual([{ ...caja, codigoBarras }]);
      }
      await editar(otro.id, { codigosBarras: ['CAJA-1'] }).then((res) =>
        expect(res.status).toBe(200),
      );
    });

    it('controla el dígito verificador', async () => {
      const { id } = await crear('Gaseosa');
      const res = await pedir('post', `/productos/${id}/presentaciones`, {
        ...CAJA,
        codigoBarras: '7790001000011',
      });
      expect(res.body.codigo).toBe('CODIGO_BARRAS_INVALIDO');
    });

    it('al reactivar el producto, no puede tenerlo otro', async () => {
      const { id } = await crear('Gaseosa');
      await definir(id, { ...CAJA, codigoBarras: 'CAJA-1' });
      const activar = (activo: boolean) =>
        pedir('patch', `/productos/${id}/estado`, { activo });
      await activar(false).expect(200);
      await crear('Agua', { codigosBarras: ['CAJA-1'] });
      expect((await activar(true)).body.codigo).toBe('CODIGO_BARRAS_REPETIDO');
    });

    it('va aparte de los del producto, y editarlo no lo toca', async () => {
      const { id } = await crear('Gaseosa', { codigosBarras: ['UNA-1'] });
      const presentaciones = await definir(id, {
        ...CAJA,
        codigoBarras: 'CAJA-1',
      });
      const editado = await editar(id, { codigosBarras: ['UNA-2'] });
      expect(editado.body.codigosBarras).toEqual(['UNA-2']);
      const { body } = await pedir('get', `/productos/${id}/detalle`);
      expect(body).toMatchObject({ codigosBarras: ['UNA-2'], presentaciones });
      // La búsqueda por texto también lo encuentra.
      const listado = await pedir('get', '/productos?buscar=CAJA-1');
      expect(listado.body.total).toBe(1);

      const csv = await pedir('get', '/productos/exportacion?formato=csv');
      expect(csv.text).toContain('UNA-2');
      expect(csv.text).not.toContain('CAJA-1');
    });

    it.each([true, false])(
      'la importación no lo toma como del producto suelto (activo: %s)',
      async (activo) => {
        const { id } = await crear('Gaseosa', { sku: 'GAS' });
        await definir(id, { ...CAJA, codigoBarras: 'CAJA-1' });
        await pedir('patch', `/productos/${id}/estado`, { activo });
        const { body } = await pedir('post', '/productos/importacion/revision')
          .field('existentes', 'actualizar')
          .attach(
            'archivo',
            Buffer.from(
              'Nombre;SKU;Unidad de medida;Precio de venta;Código de barras\r\n' +
                'Gaseosa;GAS;Unidad;100;CAJA-1\r\n' +
                (activo ? 'Otra;OTRA;Unidad;100;CAJA-1\r\n' : ''),
            ),
            'productos.csv',
          )
          .expect(200);
        const rechazadas = body.filas.filter(
          (f: { accion: string }) => f.accion === 'rechazar',
        );
        expect(rechazadas).toHaveLength(activo ? 2 : 1);
        expect(rechazadas[0].errores[0]).toContain('una presentación de');
      },
    );
  });

  describe('definirlas', () => {
    it('valida los datos y no las repite', async () => {
      const { id } = await crear('Gaseosa');
      for (const datos of [
        { ...CAJA, nombre: ' ' },
        { ...CAJA, unidades: 0 },
        { ...CAJA, unidades: 1 },
        { ...CAJA, unidades: 1.5 },
        { ...CAJA, codigoBarras: 'CON ESPACIO' },
      ]) {
        await pedir('post', `/productos/${id}/presentaciones`, datos).expect(
          400,
        );
      }
      await definir(id);
      await pedir('post', `/productos/${id}/presentaciones`, {
        ...CAJA,
        nombre: 'CAJA',
      }).expect(409);
      const todas = await definir(id, { nombre: 'Caja', unidades: 6 });
      expect(todas.map((p) => p.unidades)).toEqual(['6', '12']);
      const { body } = await pedir('get', `/stock/presentaciones/${id}`);
      expect(body).toEqual(todas);
    });

    it('con variantes, cada una tiene las suyas', async () => {
      const remera = await conTalles();
      const [s, m] = remera.variantes;
      await pedir(
        'post',
        `/productos/${remera.id}/presentaciones`,
        CAJA,
      ).expect(400);
      const [pack] = await definir(s.id, { ...CAJA, codigoBarras: 'PACK-S' });
      const repetido = await pedir(
        'post',
        `/productos/${m.id}/presentaciones`,
        {
          ...CAJA,
          codigoBarras: 'PACK-S',
        },
      );
      expect(repetido.status).toBe(409);
      const { body } = await pedir('get', `/productos/${remera.id}/detalle`);
      expect(
        body.variantes.map(
          (v: { presentaciones: object[] }) => v.presentaciones,
        ),
      ).toEqual([[pack], []]);
      await cargar(s.id, 1, deBulto(pack)).expect(204);
      expect(await stockDe(s.id)).toBe(12);
    });

    it('la unidad de medida no se cambia mientras tenga alguna', async () => {
      const { id } = await crear('Harina');
      const [caja] = await definir(id);
      const res = await editar(id, { unidadMedida: 'KG' });
      expect(res.body.codigo).toBe('UNIDAD_CON_PRESENTACIONES');
      await pedir('delete', `/productos/${id}/presentaciones/${caja.id}`);
      expect((await editar(id, { unidadMedida: 'KG' })).status).toBe(200);
    });

    it('sin la función en el plan no se definen, pero se usan y se quitan', async () => {
      const { id } = await crear('Gaseosa');
      const [caja] = await definir(id);
      await cambiarPlan('BASICO');
      const res = await pedir('post', `/productos/${id}/presentaciones`, {
        nombre: 'Pack',
        unidades: 6,
      });
      expect(res.body.codigo).toBe('FUNCION_NO_INCLUIDA');
      expect((await cambiar(id, caja.id, CAJA)).status).toBe(403);
      await cargar(id, 1, deBulto(caja)).expect(204);
      await pedir(
        'delete',
        `/productos/${id}/presentaciones/${caja.id}`,
      ).expect(200);
    });

    it('quedan en el registro de actividad', async () => {
      const { id } = await crear('Gaseosa');
      await definir(id, { ...CAJA, codigoBarras: 'CAJA-1' });
      const registro = await prisma.auditoria.findFirstOrThrow({
        where: { negocioId, accion: 'producto.editar' },
      });
      expect(JSON.stringify(registro)).toContain('Caja x 12 (código CAJA-1)');
    });

    it('las de otra empresa no existen', async () => {
      const { id } = await crear('Gaseosa');
      const [caja] = await definir(id);
      const { token, id: otra } = await conEmpresa('ajeno');
      await prisma.suscripcion.update({
        where: { negocioId: otra },
        data: { plan: { connect: { codigo: 'INTERMEDIO' } } },
      });
      const ruta = `/productos/${id}/presentaciones`;
      await pedir(
        'get',
        `/stock/presentaciones/${id}`,
        undefined,
        token,
      ).expect(404);
      await pedir('post', ruta, CAJA, token).expect(404);
      await pedir('patch', `${ruta}/${caja.id}`, CAJA, token).expect(404);
      await pedir('delete', `${ruta}/${caja.id}`, undefined, token).expect(404);
    });
  });
});
