import { Prisma } from '../generated/prisma/client.js';
import { CAMPOS, type Accion, type Campo } from './acciones.js';

type Valor = string | number | boolean | null | string[];

export type Valores = Partial<Record<Campo, Valor>>;

export type Cambio = { campo: Campo; antes: Valor; despues: Valor };

type NuevoRegistro = {
  accion: Accion;
  // Quién lo hizo; null = StockAI o el sistema.
  usuarioId: string | null;
  // Sobre qué: queda con el nombre que tenía en ese momento.
  entidadId?: string;
  entidad?: string;
  // En un alta va solo `despues`; en una baja, solo `antes`.
  antes?: Valores;
  despues?: Valores;
};

// La cuenta compartida la usa todo el personal: no se sabe qué persona fue.
export const AUTOR_COMPARTIDO = 'Empleado';
const AUTOR_STOCKAI = 'StockAI';

export const nombreCompleto = (persona: {
  nombre: string;
  apellido?: string | null;
}) => [persona.nombre, persona.apellido].filter(Boolean).join(' ');

// Una lista vacía es lo mismo que no tener el dato, y el orden no importa.
const normalizar = (valor: Valor | undefined): Valor => {
  if (!Array.isArray(valor)) return valor ?? null;
  return valor.length ? [...valor].sort((a, b) => a.localeCompare(b)) : null;
};

// Solo lo que cambió, y solo de los campos de CAMPOS.
export const diferencias = (
  antes: Valores = {},
  despues: Valores = {},
): Cambio[] =>
  (Object.keys(CAMPOS) as Campo[])
    .map((campo) => ({
      campo,
      antes: normalizar(antes[campo]),
      despues: normalizar(despues[campo]),
    }))
    .filter(
      (cambio) =>
        JSON.stringify(cambio.antes) !== JSON.stringify(cambio.despues),
    );

// Cómo figura quien hizo algo; null = StockAI o el sistema.
export async function autorDe(
  tx: Prisma.TransactionClient,
  negocioId: string,
  usuarioId: string | null,
) {
  if (!usuarioId) return AUTOR_STOCKAI;
  const usuario = await tx.usuario.findFirstOrThrow({
    where: { id: usuarioId, negocioId },
    select: { nombre: true, apellido: true, esCompartida: true },
  });
  return usuario.esCompartida ? AUTOR_COMPARTIDO : nombreCompleto(usuario);
}

// Guarda quién hizo una acción importante (HU-01-31). Va con el `tx` de la
// operación: si esa se deshace, el registro también. Guardar sin cambiar nada no
// deja registro.
export const registrarActividad = (
  tx: Prisma.TransactionClient,
  negocioId: string,
  { usuarioId, ...registro }: NuevoRegistro,
) => registrarActividades(tx, negocioId, usuarioId, [registro]);

// Varias a la vez de la misma persona, como los productos que cambia una importación.
export async function registrarActividades(
  tx: Prisma.TransactionClient,
  negocioId: string,
  usuarioId: string | null,
  registros: Omit<NuevoRegistro, 'usuarioId'>[],
) {
  const conCambios = registros
    .map(({ antes, despues, ...registro }) => ({
      ...registro,
      cambios: diferencias(antes, despues),
      esEdicion: !!antes && !!despues,
    }))
    .filter(({ cambios, esEdicion }) => cambios.length || !esEdicion);
  if (!conCambios.length) return;

  const autor = await autorDe(tx, negocioId, usuarioId);
  await tx.auditoria.createMany({
    data: conCambios.map(({ accion, entidadId, entidad, cambios }) => ({
      negocioId,
      usuarioId,
      autor,
      accion,
      entidadId,
      entidad,
      cambios,
    })),
  });
}

// Bloquea la fila que se va a modificar, para que otro cambio a la vez no deje un
// valor anterior equivocado en el registro. Tiene que ser la primera consulta de
// la transacción: la primera lectura común fija lo que ven las demás.
export async function bloquearFila(
  tx: Prisma.TransactionClient,
  tabla: 'negocios' | 'roles' | 'sucursales' | 'usuarios',
  negocioId: string,
  id = negocioId,
) {
  const deLaEmpresa =
    tabla === 'negocios'
      ? Prisma.empty
      : Prisma.sql`AND negocio_id = ${negocioId}`;
  await tx.$queryRaw`SELECT id FROM ${Prisma.raw(tabla)} WHERE id = ${id} ${deLaEmpresa} FOR UPDATE`;
}
