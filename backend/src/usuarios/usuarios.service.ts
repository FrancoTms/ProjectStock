import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { hash } from 'bcrypt';
import type { Accion } from '../auditoria/acciones.js';
import {
  bloquearFila,
  nombreCompleto,
  registrarActividad,
} from '../auditoria/registrar-actividad.js';
import { BCRYPT_ROUNDS } from '../auth/auth.service.js';
import { avisarSeguridad } from '../avisos/publicar-aviso.js';
import { Prisma } from '../generated/prisma/client.js';
import { ROLES_DE_SISTEMA } from '../permisos/catalogo.js';
import { PermisosService } from '../permisos/permisos.service.js';
import {
  ControlPlanService,
  type Recurso,
} from '../planes/control-plan.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CrearUsuarioDto } from './dto/crear-usuario.dto.js';
import { EditarUsuarioDto } from './dto/editar-usuario.dto.js';

const funcionDe = new Map(ROLES_DE_SISTEMA.map((r) => [r.clave, r.funcion]));

// Lo que ve el administrador. Nunca el hash de la contraseña.
const DATOS_USUARIO = {
  id: true,
  nombre: true,
  apellido: true,
  email: true,
  activo: true,
  esCompartida: true,
  passwordInicial: true,
  ultimoAcceso: true,
  rol: { select: { id: true, clave: true, nombre: true } },
  // Dueño y administradores acceden a todas sin asignación (HU-01-22).
  // Las desactivadas no se muestran, pero la asignación se conserva (HU-01-21).
  sucursales: {
    where: { sucursal: { activa: true } },
    select: { sucursal: { select: { id: true, nombre: true } } },
    orderBy: { sucursal: { nombre: 'asc' } },
  },
} satisfies Prisma.UsuarioSelect;

type FilaUsuario = Prisma.UsuarioGetPayload<{ select: typeof DATOS_USUARIO }>;

const aUsuario = ({ sucursales, ...usuario }: FilaUsuario) => ({
  ...usuario,
  sucursales: sucursales.map(({ sucursal }) => sucursal),
});

type DatosUsuario = ReturnType<typeof aUsuario>;

// Lo que queda en el registro de actividad (HU-01-31).
const paraRegistro = (usuario: DatosUsuario) => ({
  nombre: usuario.nombre,
  apellido: usuario.apellido,
  email: usuario.email,
  activo: usuario.activo,
  rol: usuario.rol?.nombre,
  sucursales: usuario.sucursales.map((sucursal) => sucursal.nombre),
});

type Objetivo = {
  id: string;
  activo: boolean;
  esCompartida: boolean;
  rol: { id: string; clave: string | null; esAdministrador: boolean } | null;
};

const CUENTA_DEL_DUENO =
  'La cuenta del Dueño solo la puede cambiar él, desde Mi perfil';

const correoEnUso = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  error.code === 'P2002';

// Ocupa un usuario, y un administrador si el rol lo es.
export const cupos = (rol: { esAdministrador: boolean }): Recurso[] =>
  rol.esAdministrador ? ['usuarios', 'administradores'] : ['usuarios'];

@Injectable()
export class UsuariosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly control: ControlPlanService,
    private readonly permisos: PermisosService,
  ) {}

  listar(negocioId: string) {
    return this.prisma
      .deEmpresa(negocioId)
      .usuario.findMany({
        orderBy: [{ activo: 'desc' }, { nombre: 'asc' }],
        select: DATOS_USUARIO,
      })
      .then((usuarios) => usuarios.map(aUsuario));
  }

  // Alta con contraseña inicial. En los planes sin cuentas individuales
  // (Intermedio) el empleado es la cuenta que comparte todo el personal; el
  // límite de usuarios del plan hace que sea una sola.
  async crear(negocioId: string, actorId: string, dto: CrearUsuarioDto) {
    const db = this.prisma.deEmpresa(negocioId);
    const rol = await this.rolAsignable(negocioId, dto.rolId);
    await this.exigirRolNoSuperior(negocioId, actorId, rol.id);
    const [individuales, principal, passwordHash] = await Promise.all([
      this.control.incluyeFuncion(negocioId, 'CUENTAS_INDIVIDUALES'),
      db.sucursal.findFirst({
        where: { esPrincipal: true },
        select: { id: true },
      }),
      hash(dto.password, BCRYPT_ROUNDS),
    ]);

    const compartida = !individuales && !rol.esAdministrador;
    try {
      return await this.control.conCupo(negocioId, cupos(rol), async (tx) => {
        const usuario = await tx.usuario.create({
          data: {
            negocioId,
            rolId: rol.id,
            nombre: dto.nombre,
            apellido: dto.apellido,
            email: dto.email,
            passwordHash,
            esCompartida: compartida,
            // El correo lo define el administrador: no se pide verificarlo
            // (HU-01-14).
            emailVerificado: true,
            // Con cuenta propia, en el primer ingreso define su contraseña
            // (HU-01-13). La compartida la sigue manejando el administrador.
            passwordInicial: !compartida,
          },
          select: { id: true },
        });
        // Arranca en la sucursal principal; después se le asignan otras
        // (HU-01-22).
        if (principal) {
          await tx.usuarioSucursal.create({
            data: {
              usuarioId: usuario.id,
              sucursalId: principal.id,
              negocioId,
            },
          });
        }
        const creado = await this.leer(tx, usuario.id);
        await registrarActividad(tx, negocioId, {
          accion: 'usuario.crear',
          usuarioId: actorId,
          entidadId: creado.id,
          entidad: nombreCompleto(creado),
          despues: paraRegistro(creado),
        });
        return creado;
      });
    } catch (error) {
      if (correoEnUso(error)) {
        throw new ConflictException('Ya existe una cuenta con ese correo');
      }
      throw error;
    }
  }

  async editar(
    negocioId: string,
    actorId: string,
    usuarioId: string,
    dto: EditarUsuarioDto,
  ) {
    await this.objetivo(negocioId, actorId, usuarioId);
    try {
      return await this.prisma
        .deEmpresa(negocioId)
        .$transaction((tx) =>
          this.modificar(
            tx,
            { negocioId, actorId, usuarioId, accion: 'usuario.editar' },
            () => tx.usuario.update({ where: { id: usuarioId }, data: dto }),
          ),
        );
    } catch (error) {
      if (correoEnUso(error)) {
        throw new ConflictException('Ese correo ya está en uso');
      }
      throw error;
    }
  }

  // Para la cuenta compartida es la única forma de cambiarla. Cierra las
  // sesiones abiertas con la contraseña anterior.
  async cambiarPassword(
    negocioId: string,
    actorId: string,
    usuarioId: string,
    password: string,
  ) {
    const { esCompartida } = await this.objetivo(negocioId, actorId, usuarioId);
    const passwordHash = await hash(password, BCRYPT_ROUNDS);
    // Sesiones y enlaces no tienen negocioId: el usuario ya se comprobó arriba.
    await this.prisma.$transaction(async (tx) => {
      await this.bloquear(tx, negocioId, usuarioId);
      const usuario = await tx.usuario.update({
        where: { id: usuarioId, negocioId },
        data: {
          passwordHash,
          intentosFallidos: 0,
          bloqueadoHasta: null,
          // La conoce el administrador: vuelve a ser una contraseña inicial.
          passwordInicial: !esCompartida,
        },
      });
      await tx.sesion.deleteMany({ where: { usuarioId } });
      await tx.recuperacionPassword.deleteMany({ where: { usuarioId } });
      await avisarSeguridad(tx, usuarioId, {
        titulo: 'Cambió la contraseña de tu cuenta',
        mensaje:
          'La cambió un administrador de tu empresa. Si no la tenés, pedísela.',
      });
      await registrarActividad(tx, negocioId, {
        accion: 'usuario.cambiar_password',
        usuarioId: actorId,
        entidadId: usuarioId,
        entidad: nombreCompleto(usuario),
      });
    });
  }

  // Desactivar en vez de borrar: queda el historial. Un usuario desactivado no
  // puede ingresar y sus sesiones se cierran. Al reactivarlo vuelve a ocupar
  // lugar en el plan.
  async cambiarEstado(
    negocioId: string,
    actorId: string,
    usuarioId: string,
    activo: boolean,
  ) {
    const usuario = await this.objetivo(negocioId, actorId, usuarioId);
    const db = this.prisma.deEmpresa(negocioId);
    if (usuario.activo === activo) return this.leer(db, usuarioId);
    const cambio = { negocioId, actorId, usuarioId };
    if (!activo) {
      return this.prisma.$transaction((tx) =>
        this.modificar(
          tx,
          { ...cambio, accion: 'usuario.desactivar' },
          async () => {
            await tx.sesion.deleteMany({ where: { usuarioId } });
            await tx.usuario.update({
              where: { id: usuarioId, negocioId },
              data: { activo: false, desactivadoPorPlan: false },
            });
          },
        ),
      );
    }
    const rol = usuario.rol ?? { esAdministrador: false };
    return this.control.conCupo(negocioId, cupos(rol), (tx) =>
      this.modificar(tx, { ...cambio, accion: 'usuario.reactivar' }, () =>
        tx.usuario.update({
          where: { id: usuarioId },
          data: { activo: true, desactivadoPorPlan: false },
        }),
      ),
    );
  }

  // El cambio rige desde el próximo pedido del usuario: los permisos se leen
  // de la base cada vez.
  async asignarRol(
    negocioId: string,
    actorId: string,
    usuarioId: string,
    rolId: string,
  ) {
    if (usuarioId === actorId) {
      throw new BadRequestException('No podés cambiar tu propio rol');
    }
    const usuario = await this.objetivo(negocioId, actorId, usuarioId, {
      rolDelDueno: 'El rol del Dueño no se puede cambiar',
    });
    const rol = await this.rolAsignable(negocioId, rolId);
    await this.exigirRolNoSuperior(negocioId, actorId, rol.id);

    const actualizar = (tx: Prisma.TransactionClient) =>
      this.modificar(
        tx,
        { negocioId, actorId, usuarioId, accion: 'usuario.cambiar_rol' },
        () =>
          tx.usuario.update({
            where: { id: usuarioId },
            data: { rolId: rol.id },
          }),
      );

    // Pasar a un rol de administrador ocupa un lugar más del cupo, si el
    // usuario está activo (los desactivados no ocupan lugar).
    if (
      usuario.activo &&
      rol.esAdministrador &&
      !usuario.rol?.esAdministrador
    ) {
      return this.control.conCupo(negocioId, ['administradores'], actualizar);
    }
    return this.prisma.deEmpresa(negocioId).$transaction(actualizar);
  }

  // Reemplaza las sucursales en las que trabaja un encargado o empleado. Rige
  // desde su próximo pedido: el acceso se lee de la base cada vez.
  async asignarSucursales(
    negocioId: string,
    actorId: string,
    usuarioId: string,
    sucursalIds: string[],
  ) {
    const usuario = await this.objetivo(negocioId, actorId, usuarioId);
    if (usuario.rol?.esAdministrador) {
      throw new BadRequestException(
        'Los administradores acceden a todas las sucursales: no hace falta asignarlas',
      );
    }
    const ids = [...new Set(sucursalIds)];
    const db = this.prisma.deEmpresa(negocioId);
    const validas = await db.sucursal.count({
      where: { id: { in: ids }, activa: true },
    });
    if (validas !== ids.length) {
      throw new BadRequestException(
        'Alguna de las sucursales elegidas no existe o está inactiva',
      );
    }
    return db.$transaction((tx) =>
      this.modificar(
        tx,
        { negocioId, actorId, usuarioId, accion: 'usuario.cambiar_sucursales' },
        async () => {
          // Las desactivadas quedan asignadas, por si se reactivan (HU-01-21).
          await tx.usuarioSucursal.deleteMany({
            where: { usuarioId, sucursal: { activa: true } },
          });
          await tx.usuarioSucursal.createMany({
            data: ids.map((sucursalId) => ({
              usuarioId,
              sucursalId,
              negocioId,
            })),
          });
        },
      ),
    );
  }

  private leer(db: Pick<Prisma.TransactionClient, 'usuario'>, id: string) {
    return db.usuario
      .findUniqueOrThrow({ where: { id }, select: DATOS_USUARIO })
      .then(aUsuario);
  }

  // Aplica el cambio y deja en el registro de actividad qué tenía y qué quedó.
  private async modificar(
    tx: Prisma.TransactionClient,
    {
      negocioId,
      actorId,
      usuarioId,
      accion,
    }: {
      negocioId: string;
      actorId: string;
      usuarioId: string;
      accion: Accion;
    },
    cambiar: () => Promise<unknown>,
  ) {
    await this.bloquear(tx, negocioId, usuarioId);
    const antes = await this.leer(tx, usuarioId);
    await cambiar();
    const despues = await this.leer(tx, usuarioId);
    await registrarActividad(tx, negocioId, {
      accion,
      usuarioId: actorId,
      entidadId: usuarioId,
      entidad: nombreCompleto(antes),
      antes: paraRegistro(antes),
      despues: paraRegistro(despues),
    });
    return despues;
  }

  // Vuelve a controlar que no sea el Dueño, ya con la fila bloqueada: pudieron
  // transferirle la titularidad después de objetivo() (HU-01-32).
  private async bloquear(
    tx: Prisma.TransactionClient,
    negocioId: string,
    usuarioId: string,
  ) {
    await bloquearFila(tx, 'usuarios', negocioId, usuarioId);
    const dueno = await tx.usuario.count({
      where: { id: usuarioId, negocioId, rol: { clave: 'DUENO' } },
    });
    if (dueno) throw new ConflictException(CUENTA_DEL_DUENO);
  }

  // El usuario que se va a modificar. No vale para uno mismo (para eso está
  // Mi perfil) ni para el Dueño, que solo se gestiona él, ni para quien tenga
  // más permisos que el actor.
  private async objetivo(
    negocioId: string,
    actorId: string,
    usuarioId: string,
    { rolDelDueno = CUENTA_DEL_DUENO } = {},
  ): Promise<Objetivo> {
    if (usuarioId === actorId) {
      throw new BadRequestException(
        'Tu propia cuenta no se gestiona desde acá: usá Mi perfil',
      );
    }
    const usuario = await this.prisma.deEmpresa(negocioId).usuario.findUnique({
      where: { id: usuarioId },
      select: {
        id: true,
        activo: true,
        esCompartida: true,
        rol: { select: { id: true, clave: true, esAdministrador: true } },
      },
    });
    if (!usuario) throw new NotFoundException('No existe ese usuario');
    if (usuario.rol?.clave === 'DUENO')
      throw new ConflictException(rolDelDueno);
    if (usuario.rol) {
      await this.permisos.exigirRolNoSuperior(
        negocioId,
        actorId,
        usuario.rol.id,
        'No podés gestionar a un usuario que tenga más permisos que vos',
      );
    }
    return usuario;
  }

  private exigirRolNoSuperior(
    negocioId: string,
    actorId: string,
    rolId: string,
  ) {
    return this.permisos.exigirRolNoSuperior(
      negocioId,
      actorId,
      rolId,
      'No podés asignar un rol que tenga más permisos que el tuyo',
    );
  }

  // El rol tiene que ser de la empresa, no el del Dueño y estar en el plan.
  async rolAsignable(negocioId: string, rolId: string) {
    const rol = await this.prisma.deEmpresa(negocioId).rol.findUnique({
      where: { id: rolId },
      select: { id: true, clave: true, esAdministrador: true },
    });
    if (!rol) throw new NotFoundException('No existe ese rol');
    if (rol.clave === 'DUENO') {
      throw new BadRequestException('La empresa tiene un solo Dueño');
    }
    const funcion = rol.clave
      ? funcionDe.get(rol.clave as never)
      : 'ROLES_PERSONALIZADOS';
    if (funcion) await this.control.exigirFuncion(negocioId, funcion);
    return rol;
  }
}
