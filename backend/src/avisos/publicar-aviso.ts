import type { Prisma } from '../generated/prisma/client.js';
import { CANALES_INICIALES, TIPOS_DE_AVISO, type TipoAviso } from './tipos.js';

type Textos = { titulo: string; mensaje: string };

type NuevoAviso = Textos & {
  // Los de seguridad son de una sola persona: van con avisarSeguridad().
  tipo: Exclude<TipoAviso, 'SEGURIDAD_CUENTA'>;
  // Si el aviso es de una sucursal, solo lo recibe quien trabaja en ella.
  sucursalId?: string;
  // Quien provocó el aviso: no hace falta contarle lo que acaba de hacer.
  excepto?: string;
};

type Destinatario = { usuarioId: string; sistema: boolean; correo: boolean };

// Crea un aviso para los usuarios activos de la empresa que tienen el permiso del
// tipo y acceso a la sucursal, por los canales que eligió cada uno (HU-01-30). Va
// con el `tx` de la operación que lo origina: si esa se deshace, el aviso también.
// El correo lo manda después EnvioAvisosService.
export async function publicarAviso(
  tx: Prisma.TransactionClient,
  negocioId: string,
  { tipo, titulo, mensaje, sucursalId, excepto }: NuevoAviso,
) {
  const { permiso } = TIPOS_DE_AVISO[tipo];
  const usuarios = await tx.usuario.findMany({
    where: {
      negocioId,
      activo: true,
      ...(excepto && { id: { not: excepto } }),
      // El Dueño tiene todos los permisos, aunque no figuren en su rol.
      rol: {
        OR: [
          { clave: 'DUENO' },
          { permisos: { some: { permiso: { codigo: permiso } } } },
        ],
      },
      ...(sucursalId && {
        OR: [
          { rol: { esAdministrador: true } },
          { sucursales: { some: { sucursalId } } },
        ],
      }),
    },
    select: {
      id: true,
      preferenciasAvisos: {
        where: { tipo },
        select: { sistema: true, correo: true },
      },
    },
  });
  await crear(
    tx,
    { negocioId, sucursalId, tipo, titulo, mensaje },
    usuarios.map(({ id, preferenciasAvisos: [elegidos] }) => ({
      usuarioId: id,
      ...(elegidos ?? CANALES_INICIALES),
    })),
  );
}

// Aviso de seguridad para el dueño de la cuenta. Va siempre por los dos canales,
// también a quien hizo el cambio: puede no haber sido esa persona.
export async function avisarSeguridad(
  tx: Prisma.TransactionClient,
  usuarioId: string,
  textos: Textos,
) {
  const { negocioId } = await tx.usuario.findUniqueOrThrow({
    where: { id: usuarioId },
    select: { negocioId: true },
  });
  // Los avisos son de una empresa: una cuenta que todavía no la tiene no recibe.
  if (!negocioId) return;
  await crear(tx, { negocioId, tipo: 'SEGURIDAD_CUENTA', ...textos }, [
    { usuarioId, sistema: true, correo: true },
  ]);
}

async function crear(
  tx: Prisma.TransactionClient,
  aviso: Textos & { negocioId: string; sucursalId?: string; tipo: TipoAviso },
  destinatarios: Destinatario[],
) {
  const reciben = destinatarios.filter((d) => d.sistema || d.correo);
  if (!reciben.length) return;

  const { id: avisoId } = await tx.aviso.create({
    data: aviso,
    select: { id: true },
  });
  const ahora = new Date();
  await tx.avisoUsuario.createMany({
    data: reciben.map(({ usuarioId, sistema, correo }) => ({
      avisoId,
      usuarioId,
      negocioId: aviso.negocioId,
      enSistema: sistema,
      enviarCorreoEn: correo ? ahora : null,
    })),
  });
}
