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

// Una imagen PNG de 1x1.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

describe('Datos de la empresa (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const DOMINIO = '@empresa-datos-e2e.test';
  const SUFIJO = ' empresa-datos-e2e';
  const password = 'Segura123';

  let dueno: string;
  let negocioId: string;

  const servidor = () => request(app.getHttpServer());
  const como = (token: string) => ({
    get: (url: string) =>
      servidor().get(url).set('Authorization', `Bearer ${token}`),
    patch: (url: string) =>
      servidor().patch(url).set('Authorization', `Bearer ${token}`),
    put: (url: string) =>
      servidor().put(url).set('Authorization', `Bearer ${token}`),
    delete: (url: string) =>
      servidor().delete(url).set('Authorization', `Bearer ${token}`),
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
    return res.body.token as string;
  };
  const crearEmpresa = async (token: string, nombre: string) => {
    const res = await servidor()
      .post('/api/empresas')
      .set('Authorization', `Bearer ${token}`)
      .send({ nombre: `${nombre}${SUFIJO}`, plan: 'BASICO' })
      .expect(201);
    return res.body.id as string;
  };
  // El empleado por defecto no tiene empresa.editar.
  const empleado = async () => {
    const token = await registrar('empleado');
    const rol = await prisma.rol.findFirstOrThrow({
      where: { negocioId, clave: 'EMPLEADO' },
    });
    await prisma.usuario.update({
      where: { email: `empleado${DOMINIO}` },
      data: { negocioId, rolId: rol.id },
    });
    return token;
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
    dueno = await registrar('dueno');
    negocioId = await crearEmpresa(dueno, 'Almacén');
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  it('el Dueño ve los datos de su empresa', async () => {
    const res = await como(dueno).get('/api/empresas/actual/datos').expect(200);
    expect(res.body).toMatchObject({
      nombre: `Almacén${SUFIJO}`,
      razonSocial: null,
      cuit: null,
      condicionIva: null,
      email: null,
      telefono: null,
      tieneLogo: false,
    });
  });

  it('guarda los cambios y el nombre nuevo se ve en todo el sistema', async () => {
    const res = await como(dueno)
      .patch('/api/empresas/actual')
      .send({
        nombre: `  Almacén Don Pepe${SUFIJO} `,
        razonSocial: 'Pepe SRL',
        cuit: '30712345671',
        condicionIva: 'RESPONSABLE_INSCRIPTO',
        email: ' Ventas@DonPepe.com ',
        telefono: '+54 11 4444-5555',
      })
      .expect(200);
    expect(res.body).toMatchObject({
      nombre: `Almacén Don Pepe${SUFIJO}`,
      razonSocial: 'Pepe SRL',
      cuit: '30-71234567-1',
      condicionIva: 'RESPONSABLE_INSCRIPTO',
      email: 'ventas@donpepe.com',
      telefono: '+54 11 4444-5555',
    });

    const actual = await como(dueno).get('/api/empresas/actual').expect(200);
    expect(actual.body.empresa.nombre).toBe(`Almacén Don Pepe${SUFIJO}`);
  });

  it('acepta el CUIT con guiones y borra los datos que se dejan vacíos', async () => {
    await como(dueno)
      .patch('/api/empresas/actual')
      .send({ cuit: '20-12345678-6', telefono: '4444-5555' })
      .expect(200);
    const res = await como(dueno)
      .patch('/api/empresas/actual')
      .send({ telefono: '' })
      .expect(200);
    expect(res.body).toMatchObject({ cuit: '20-12345678-6', telefono: null });
  });

  it.each([
    ['dígito verificador incorrecto', '20123456785'],
    ['menos de 11 números', '2012345678'],
    ['letras', '20-1234567A-6'],
    ['prefijo inexistente', '11123456786'],
  ])('rechaza un CUIT con %s', async (_caso, cuit) => {
    const res = await como(dueno)
      .patch('/api/empresas/actual')
      .send({ cuit })
      .expect(400);
    expect(res.body.message).toContain(
      'El CUIT no es válido: revisá los 11 números y el dígito verificador',
    );
    const datos = await prisma.negocio.findUniqueOrThrow({
      where: { id: negocioId },
    });
    expect(datos.cuit).toBeNull();
  });

  it('valida el resto de los datos', async () => {
    const enviar = (datos: object) =>
      como(dueno).patch('/api/empresas/actual').send(datos).expect(400);

    let res = await enviar({ nombre: '   ' });
    expect(res.body.message).toContain(
      'El nombre de la empresa es obligatorio',
    );
    res = await enviar({ nombre: null });
    expect(res.body.message).toContain(
      'El nombre de la empresa es obligatorio',
    );
    res = await enviar({ condicionIva: 'CONSUMIDOR' });
    expect(res.body.message).toContain('Elegí una condición frente al IVA');
    res = await enviar({ email: 'no-es-correo' });
    expect(res.body.message).toContain('El correo no es válido');
    res = await enviar({ telefono: 'llamame' });
    expect(res.body.message[0]).toMatch(/^El teléfono/);
    // El estado o el plan no se cambian desde acá.
    await enviar({ estado: 'SUSPENDIDO' });
  });

  it('sin permiso no se ven ni se modifican los datos', async () => {
    const token = await empleado();
    await como(token).get('/api/empresas/actual/datos').expect(403);
    const res = await como(token)
      .patch('/api/empresas/actual')
      .send({ nombre: 'Otro nombre' })
      .expect(403);
    expect(res.body.codigo).toBe('SIN_PERMISO');
    await como(token)
      .put('/api/empresas/actual/logo')
      .attach('logo', PNG, 'logo.png')
      .expect(403);
    await como(token).delete('/api/empresas/actual/logo').expect(403);
  });

  describe('logo', () => {
    it('se sube, lo ve todo el personal y se puede quitar', async () => {
      await como(dueno).get('/api/empresas/actual/logo').expect(404);

      const res = await como(dueno)
        .put('/api/empresas/actual/logo')
        .attach('logo', PNG, 'logo.png')
        .expect(200);
      expect(res.body.tieneLogo).toBe(true);

      const token = await empleado();
      const logo = await como(token)
        .get('/api/empresas/actual/logo')
        .buffer(true)
        .parse((r, listo) => {
          const partes: Buffer[] = [];
          r.on('data', (parte: Buffer) => partes.push(parte));
          r.on('end', () => listo(null, Buffer.concat(partes)));
        })
        .expect(200);
      expect(logo.headers['content-type']).toBe('image/png');
      expect(Buffer.compare(logo.body as Buffer, PNG)).toBe(0);

      await como(dueno).delete('/api/empresas/actual/logo').expect(204);
      await como(token).get('/api/empresas/actual/logo').expect(404);
    });

    it('solo acepta imágenes PNG, JPG o WebP', async () => {
      const res = await como(dueno)
        .put('/api/empresas/actual/logo')
        // El nombre dice imagen, el contenido no.
        .attach('logo', Buffer.from('<script>alert(1)</script>'), 'logo.png')
        .expect(400);
      expect(res.body.message).toBe('El logo tiene que ser PNG, JPG o WebP');
    });

    it('pide elegir una imagen', async () => {
      const res = await como(dueno)
        .put('/api/empresas/actual/logo')
        .expect(400);
      expect(res.body.message).toBe('Elegí una imagen');
    });

    it('no acepta más de 1 MB', async () => {
      const grande = Buffer.concat([PNG, Buffer.alloc(1024 * 1024)]);
      const res = await como(dueno)
        .put('/api/empresas/actual/logo')
        .attach('logo', grande, 'logo.png')
        .expect(413);
      expect(res.body.message).toBe('El logo no puede pesar más de 1 MB');
    });

    it('cada empresa ve solo su logo', async () => {
      await como(dueno)
        .put('/api/empresas/actual/logo')
        .attach('logo', PNG, 'logo.png')
        .expect(200);
      const otro = await registrar('otro');
      await crearEmpresa(otro, 'Otra');
      await como(otro).get('/api/empresas/actual/logo').expect(404);
    });
  });
});
