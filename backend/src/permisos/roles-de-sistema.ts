import { Prisma } from '../generated/prisma/client.js';
import { PERMISOS, ROLES_DE_SISTEMA, type ClaveRol } from './catalogo.js';

// Sincroniza la tabla permisos con el catálogo del código. Primero crea los que
// faltan sin fallar por duplicados: varios procesos pueden arrancar a la vez
// (por ejemplo, los archivos de test en paralelo) y un upsert ahí choca.
export async function cargarPermisos(db: Prisma.TransactionClient) {
  await db.permiso.createMany({
    data: PERMISOS.map(({ codigo, modulo, descripcion }) => ({
      codigo,
      modulo,
      descripcion,
    })),
    skipDuplicates: true,
  });
  for (const { codigo, modulo, descripcion } of PERMISOS) {
    await db.permiso.update({
      where: { codigo },
      data: { modulo, descripcion },
    });
  }
}

// Crea en la empresa los roles de sistema que le falten, con sus permisos
// iniciales. Los que ya existen no se tocan: sus permisos los puede haber
// cambiado el administrador. Devuelve el id de cada rol.
export async function prepararRolesDeSistema(
  db: Prisma.TransactionClient,
  negocioId: string,
) {
  const permisos = await db.permiso.findMany({
    select: { id: true, codigo: true },
  });
  const idPermiso = new Map(permisos.map((p) => [p.codigo, p.id]));
  const ids = {} as Record<ClaveRol, string>;

  for (const rol of ROLES_DE_SISTEMA) {
    // Un rol creado antes con el mismo nombre pasa a ser el de sistema.
    const existente = await db.rol.findFirst({
      where: {
        negocioId,
        OR: [{ clave: rol.clave }, { nombre: rol.nombre, clave: null }],
      },
      select: { id: true, clave: true },
    });
    if (existente) {
      if (!existente.clave) {
        await db.rol.update({
          where: { id: existente.id },
          data: { clave: rol.clave, esSistema: true },
        });
      }
      ids[rol.clave] = existente.id;
      continue;
    }
    const faltantes = rol.permisos.filter((p) => !idPermiso.has(p));
    if (faltantes.length) {
      throw new Error(`Faltan permisos en la base: ${faltantes.join(', ')}`);
    }
    const creado = await db.rol.create({
      data: {
        negocioId,
        clave: rol.clave,
        nombre: rol.nombre,
        descripcion: rol.descripcion,
        esSistema: true,
        esAdministrador: rol.esAdministrador,
      },
      select: { id: true },
    });
    if (rol.permisos.length) {
      await db.rolPermiso.createMany({
        data: rol.permisos.map((codigo) => ({
          rolId: creado.id,
          permisoId: idPermiso.get(codigo)!,
          negocioId,
        })),
      });
    }
    ids[rol.clave] = creado.id;
  }
  return ids;
}
