import { NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';

type Datos = Record<string, unknown>;

const LECTURAS = [
  'findUnique',
  'findUniqueOrThrow',
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'count',
  'aggregate',
  'groupBy',
];
const ACTUALIZACIONES = ['update', 'updateMany'];
const BORRADOS = ['delete', 'deleteMany'];
const ALTAS = ['create', 'createMany'];

// Iguales para todas las empresas: se consultan, pero no se modifican.
const CATALOGOS = ['Plan', 'Permiso'];

// Se agregan y se consultan, pero nunca se modifican ni se borran (HU-01-31,
// HU-02-24, HU-02-13, HU-02-39).
const SOLO_ALTAS = [
  'Auditoria',
  'MovimientoStock',
  'MovimientoLote',
  'HistorialPrecio',
];

// Con ellos se irían sus movimientos: un producto se desactiva (HU-02-05), una
// transferencia se cancela (HU-02-31) y un recuento se descarta (HU-02-34).
const SIN_BORRADO = ['Producto', 'Transferencia', 'Recuento'];

// Registro inexistente o referencia a uno que no es de la empresa.
const CODIGOS_NO_ENCONTRADO = ['P2025', 'P2003'];

const camposDe = (modelo: string) =>
  Object.keys(
    (Prisma as unknown as Record<string, object>)[`${modelo}ScalarFieldEnum`],
  );

const comoLista = (valor: unknown) =>
  valor === undefined ? [] : Array.isArray(valor) ? valor : [valor];

function exigirSoloCampos(modelo: string, objeto: unknown, motivo: string) {
  const campos = camposDe(modelo);
  const relacion = Object.keys(objeto ?? {}).find((c) => !campos.includes(c));
  if (relacion) throw new Error(`${modelo}.${relacion}: ${motivo}`);
}

// Agrega la condición con AND: el filtro que ya traía la consulta no la puede pisar.
const filtrar = (args: Datos, condicion: Datos) => {
  const where = (args.where ?? {}) as Datos;
  return {
    ...args,
    where: { ...where, AND: [condicion, ...comoLista(where.AND)] },
  };
};

function limitarArgs(
  modelo: string,
  operacion: string,
  args: Datos,
  negocioId: string,
): Datos {
  const esLectura = LECTURAS.includes(operacion);

  if (CATALOGOS.includes(modelo) && esLectura) {
    // Las relaciones de un catálogo llevan a datos de todas las empresas.
    for (const seleccion of [args.select, args.include]) {
      if (operacion !== 'count') {
        exigirSoloCampos(modelo, seleccion, 'un catálogo no trae relaciones');
      }
    }
    return args;
  }

  if (SOLO_ALTAS.includes(modelo) && !esLectura && !ALTAS.includes(operacion)) {
    throw new Error(`${modelo}.${operacion}: los registros no se modifican`);
  }

  if (SIN_BORRADO.includes(modelo) && BORRADOS.includes(operacion)) {
    throw new Error(
      `${modelo}.${operacion}: no se borra, porque se irían sus movimientos`,
    );
  }

  const datos = (valor: unknown, esAlta: boolean) => {
    const uno = (fila: Datos) => {
      exigirSoloCampos(
        modelo,
        fila,
        'guardá cada registro por separado, no anidado',
      );
      return esAlta || 'negocioId' in fila ? { ...fila, negocioId } : fila;
    };
    return Array.isArray(valor) ? valor.map(uno) : uno(valor as Datos);
  };

  if (modelo === 'Negocio') {
    if (esLectura) return filtrar(args, { id: negocioId });
    if (ACTUALIZACIONES.includes(operacion)) {
      exigirSoloCampos(modelo, args.data, 'guardá cada registro por separado');
      return filtrar(args, { id: negocioId });
    }
  } else if (camposDe(modelo).includes('negocioId')) {
    if (esLectura || BORRADOS.includes(operacion)) {
      return filtrar(args, { negocioId });
    }
    if (ACTUALIZACIONES.includes(operacion)) {
      return {
        ...filtrar(args, { negocioId }),
        data: datos(args.data, false),
      };
    }
    if (ALTAS.includes(operacion)) {
      return { ...args, data: datos(args.data, true) };
    }
    if (operacion === 'upsert') {
      return {
        ...filtrar(args, { negocioId }),
        create: datos(args.create, true),
        update: datos(args.update, false),
      };
    }
  }

  // Ante la duda se rechaza: un modelo nuevo sin negocioId no queda expuesto.
  throw new Error(`${modelo}.${operacion} no se puede usar con deEmpresa()`);
}

// El SQL directo no se puede limitar solo: al menos tiene que recibir la empresa.
function exigirEmpresaEnSql(args: unknown, negocioId: string) {
  const valores = (args as Partial<Prisma.Sql>)?.values;
  if (!Array.isArray(valores) || !valores.includes(negocioId)) {
    throw new Error('El SQL directo tiene que filtrar por el negocioId');
  }
}

// Limita todas las consultas a una empresa. Reconoce los modelos por su campo
// negocioId, así que los nuevos quedan aislados sin agregarlos a ninguna lista.
export const aislarEmpresa = (negocioId: string) =>
  Prisma.defineExtension({
    name: 'aislar-empresa',
    query: {
      async $allOperations({ model, operation, args, query }) {
        if (!model) {
          exigirEmpresaEnSql(args, negocioId);
          return query(args);
        }
        const limitados = limitarArgs(
          model,
          operation,
          (args ?? {}) as Datos,
          negocioId,
        );
        try {
          return await query(limitados);
        } catch (error) {
          if (
            error instanceof Prisma.PrismaClientKnownRequestError &&
            CODIGOS_NO_ENCONTRADO.includes(error.code) &&
            // Al borrar, P2003 es otra cosa: el registro todavía está en uso.
            !(error.code === 'P2003' && BORRADOS.includes(operation))
          ) {
            // Igual si no existe que si es de otra empresa.
            throw new NotFoundException('No encontrado');
          }
          throw error;
        }
      },
    },
  });
