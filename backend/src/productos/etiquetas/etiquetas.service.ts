import { randomInt } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { registrarActividades } from '../../auditoria/registrar-actividad.js';
import { Prisma } from '../../generated/prisma/client.js';
import { ControlPlanService } from '../../planes/control-plan.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { coincide } from '../busqueda.js';
import { conVerificador } from '../codigos-barras.js';
import { buscarPorCodigo } from '../por-codigo.js';
import { ABREVIATURAS } from '../unidades.js';
import { conVariante } from '../variantes.js';
import { sePuedeImprimir } from './barras.js';
import { crearPdf, sinLugar } from './crear-pdf.js';
import {
  type BuscarParaEtiquetasDto,
  type ImprimirEtiquetasDto,
  MAXIMO_ETIQUETAS,
} from './dto/etiquetas.dto.js';
import { FORMATOS } from './formatos.js';

const MAXIMO_BUSQUEDA = 20;

// Un EAN-13 que empieza con 2 es de uso interno: ningún producto de fábrica lo tiene. Con
// 29 quedan libres los que suelen usar las balanzas (20 a 28).
const PREFIJO_INTERNO = '29';

// Generar muchos juntos puede tardar más que lo habitual.
const TIEMPO_MAXIMO = 20_000;

const DATOS = {
  id: true,
  sku: true,
  nombre: true,
  variante: true,
  unidadMedida: true,
  precioVenta: true,
  productoPadreId: true,
  // Sin los de las presentaciones: la etiqueta es del producto suelto.
  codigosBarras: {
    where: { presentacionId: null },
    orderBy: [{ creadoEn: 'asc' }, { codigo: 'asc' }],
    select: { codigo: true },
  },
} satisfies Prisma.ProductoSelect;

type Producto = Prisma.ProductoGetPayload<{ select: typeof DATOS }>;

// El que va en la etiqueta: el primero que se cargó, de los que se pueden imprimir.
const codigoDe = ({ codigosBarras }: Producto) =>
  codigosBarras.find(({ codigo }) => sePuedeImprimir(codigo))?.codigo ?? null;

const paraElegir = (producto: Producto) => ({
  id: producto.id,
  sku: producto.sku,
  nombre: producto.nombre,
  variante: producto.variante,
  unidadMedida: producto.unidadMedida,
  precioVenta: producto.precioVenta,
  // null = hay que generarle uno.
  codigo: codigoDe(producto),
});

const conflicto = (codigo: string, message: string, productos: Producto[]) =>
  new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    codigo,
    message,
    productoIds: productos.map((p) => p.id),
  });

// "Yerba", "Yerba y Azúcar", "Yerba, Azúcar y 3 más".
const nombrar = (productos: Producto[]) => {
  const nombres = productos.slice(0, 2).map((p) => `"${conVariante(p)}"`);
  const resto = productos.length - nombres.length;
  return resto ? `${nombres.join(', ')} y ${resto} más` : nombres.join(' y ');
};

// Etiquetas con código y precio (HU-02-22).
@Injectable()
export class EtiquetasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly control: ControlPlanService,
  ) {}

  // Los activos que se venden: los simples y cada variante.
  async productos(
    negocioId: string,
    { buscar, producto }: BuscarParaEtiquetasDto,
  ) {
    const db = this.prisma.deEmpresa(negocioId);
    // Por el SKU del producto que las agrupa aparecen todas sus variantes.
    const filtros = [
      buscar
        ? Prisma.sql`AND ((${coincide(buscar, 'v')}) OR (${coincide(buscar, 'p')}))`
        : Prisma.empty,
      producto
        ? Prisma.sql`AND (v.id = ${producto} OR p.id = ${producto})`
        : Prisma.empty,
    ];
    const filas = await db.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT v.id FROM productos v
      JOIN productos p ON p.id = COALESCE(v.producto_padre_id, v.id)
      WHERE v.negocio_id = ${negocioId} AND v.activo = true
        AND v.con_variantes = false ${filtros[0]} ${filtros[1]}
      ORDER BY p.nombre, p.id, v.orden_variante, v.id
      ${producto ? Prisma.empty : Prisma.sql`LIMIT ${MAXIMO_BUSQUEDA}`}`);
    const productos = await this.leer(
      db,
      filas.map((f) => f.id),
    );
    return productos.map(paraElegir);
  }

  async porCodigo(negocioId: string, codigo: string) {
    const db = this.prisma.deEmpresa(negocioId);
    const encontrado = await buscarPorCodigo(db, codigo);
    if (encontrado.conVariantes) {
      throw new ConflictException(
        `${encontrado.nombre} tiene variantes: escaneá el código de la que querés etiquetar`,
      );
    }
    if (!encontrado.activo) {
      throw new ConflictException(
        `${conVariante(encontrado)} está inactivo: para etiquetarlo hay que reactivarlo`,
      );
    }
    const [producto] = await this.leer(db, [encontrado.id]);
    return paraElegir(producto);
  }

  // Los que ya tienen quedan como están. Devuelve cómo quedaron todos.
  generarCodigos(negocioId: string, actorId: string, productoIds: string[]) {
    // conCupo() atiende de a uno los cambios del catálogo: nadie toma el mismo código
    // mientras tanto.
    return this.control.conCupo(
      negocioId,
      [],
      async (tx) => {
        const productos = await this.leer(tx, productoIds);
        const sinCodigo = productos.filter((p) => !codigoDe(p));
        if (!sinCodigo.length) return productos.map(paraElegir);

        const nuevos = await this.codigosLibres(tx, sinCodigo.length);
        const porId = new Map(sinCodigo.map((p, i) => [p.id, nuevos[i]]));
        await tx.codigoBarras.createMany({
          data: [...porId].map(([productoId, codigo]) => ({
            negocioId,
            productoId,
            codigo,
          })),
        });
        // Es la versión que controla la edición: si alguien lo estaba editando, guardaría
        // la lista de códigos sin el nuevo. Una variante se edita desde el que la agrupa.
        await tx.producto.updateMany({
          where: {
            id: {
              in: [...new Set(sinCodigo.map((p) => p.productoPadreId ?? p.id))],
            },
          },
          data: { actualizadoEn: new Date() },
        });
        await registrarActividades(
          tx,
          negocioId,
          actorId,
          sinCodigo.map((p) => {
            const antes = p.codigosBarras.map((c) => c.codigo);
            return {
              accion: 'producto.editar' as const,
              entidadId: p.id,
              entidad: conVariante(p).slice(0, 255),
              antes: { codigoBarras: antes },
              despues: { codigoBarras: [...antes, porId.get(p.id)!] },
            };
          }),
        );
        return productos.map((p) => ({
          ...paraElegir(p),
          codigo: porId.get(p.id) ?? codigoDe(p),
        }));
      },
      TIEMPO_MAXIMO,
    );
  }

  // Con el nombre, el precio y el código que tiene cada producto en este momento.
  async imprimir(
    negocioId: string,
    { formato: codigoFormato, productos: pedidos }: ImprimirEtiquetasDto,
  ) {
    const total = pedidos.reduce((suma, p) => suma + p.cantidad, 0);
    if (total > MAXIMO_ETIQUETAS) {
      throw new BadRequestException(
        `Son ${total.toLocaleString('es-AR')} etiquetas y podés imprimir hasta ${MAXIMO_ETIQUETAS.toLocaleString('es-AR')} a la vez: hacelo en partes`,
      );
    }
    const productos = await this.leer(
      this.prisma.deEmpresa(negocioId),
      pedidos.map((p) => p.productoId),
    );
    const sinCodigo = productos.filter((p) => !codigoDe(p));
    if (sinCodigo.length) {
      throw conflicto(
        'PRODUCTOS_SIN_CODIGO',
        `Falta el código de barras de ${nombrar(sinCodigo)}: generalo o quitalo de la lista`,
        sinCodigo,
      );
    }
    const formato = FORMATOS[codigoFormato];
    const noEntran = new Set(
      sinLugar(
        productos.map((p) => codigoDe(p)!),
        formato,
      ),
    );
    if (noEntran.size) {
      const largos = productos.filter((p) => noEntran.has(codigoDe(p)!));
      throw conflicto(
        'CODIGO_NO_ENTRA',
        `El código de barras de ${nombrar(largos)} es muy largo para ese tamaño y no se podría leer: elegí una etiqueta más ancha`,
        largos,
      );
    }

    const { moneda } = await this.prisma.negocio.findUniqueOrThrow({
      where: { id: negocioId },
      select: { moneda: true },
    });
    const importes = new Intl.NumberFormat('es-AR', {
      style: 'currency',
      currency: moneda,
    });
    return crearPdf(
      productos.map((p, i) => ({
        nombre: p.nombre,
        variante: p.variante,
        precio:
          importes.format(Number(p.precioVenta)) +
          // Lo que va por peso, volumen o longitud: "$ 1.500,00 / kg".
          (p.unidadMedida === 'UNIDAD'
            ? ''
            : ` / ${ABREVIATURAS[p.unidadMedida]}`),
        codigo: codigoDe(p)!,
        cantidad: pedidos[i].cantidad,
      })),
      formato,
    );
  }

  // En el mismo orden. Si alguno ya no se vende, se rechaza.
  private async leer(db: Prisma.TransactionClient, ids: string[]) {
    const productos = await db.producto.findMany({
      where: { id: { in: ids }, activo: true, conVariantes: false },
      select: DATOS,
    });
    const porId = new Map(productos.map((p) => [p.id, p]));
    if (porId.size < ids.length) {
      throw new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        codigo: 'PRODUCTOS_NO_DISPONIBLES',
        message:
          'Alguno de los productos ya no está activo: lo quitamos de la lista',
        productoIds: ids.filter((id) => !porId.has(id)),
      });
    }
    return ids.map((id) => porId.get(id)!);
  }

  // Al azar y no el que sigue: así no se repite uno que se quitó y quedó pegado en una
  // etiqueta. Se controla contra todos los de la empresa, también los de productos
  // inactivos y los de las presentaciones.
  private async codigosLibres(tx: Prisma.TransactionClient, cuantos: number) {
    const libres = new Set<string>();
    while (libres.size < cuantos) {
      const candidatos = Array.from({ length: cuantos - libres.size }, () =>
        conVerificador(
          `${PREFIJO_INTERNO}${String(randomInt(10 ** 10)).padStart(10, '0')}`,
        ),
      );
      const usados = await tx.codigoBarras.findMany({
        where: { codigo: { in: candidatos } },
        select: { codigo: true },
      });
      const enUso = new Set(usados.map((u) => u.codigo));
      for (const codigo of candidatos) {
        if (!enUso.has(codigo)) libres.add(codigo);
      }
    }
    return [...libres];
  }
}
