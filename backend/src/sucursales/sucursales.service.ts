import { ConflictException, Injectable } from '@nestjs/common';
import type { Accion } from '../auditoria/acciones.js';
import {
  bloquearFila,
  registrarActividad,
} from '../auditoria/registrar-actividad.js';
import { Prisma } from '../generated/prisma/client.js';
import {
  ControlPlanService,
  type Recurso,
} from '../planes/control-plan.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { abrirStockDeSucursal } from '../productos/stock-inicial.js';
import {
  CrearSucursalDto,
  EditarSucursalDto,
} from './dto/crear-sucursal.dto.js';

const DATOS_SUCURSAL = {
  id: true,
  nombre: true,
  direccion: true,
  telefono: true,
  esPrincipal: true,
  activa: true,
  soloConsulta: true,
  creadoEn: true,
  // Usuarios activos asignados a la sucursal.
  _count: {
    select: { usuarios: { where: { usuario: { activo: true } } } },
  },
} satisfies Prisma.SucursalSelect;

type FilaSucursal = Prisma.SucursalGetPayload<{
  select: typeof DATOS_SUCURSAL;
}>;

const aSucursal = ({ _count, ...sucursal }: FilaSucursal) => ({
  ...sucursal,
  usuarios: _count.usuarios,
});

// Lo que queda en el registro de actividad (HU-01-31).
const paraRegistro = ({
  nombre,
  direccion,
  telefono,
  activa,
}: FilaSucursal) => ({
  nombre,
  direccion,
  telefono,
  activa,
});

// El índice único (negocio, nombre) no distingue mayúsculas.
const nombreRepetido = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  error.code === 'P2002';

const yaExiste = () =>
  new ConflictException('Ya hay una sucursal con ese nombre en tu empresa');

@Injectable()
export class SucursalesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly control: ControlPlanService,
  ) {}

  // Con el máximo del plan, para que la pantalla avise antes de intentar.
  async listar(negocioId: string) {
    const [sucursales, plan] = await Promise.all([
      this.prisma.deEmpresa(negocioId).sucursal.findMany({
        orderBy: [
          { esPrincipal: 'desc' },
          { activa: 'desc' },
          { nombre: 'asc' },
        ],
        select: DATOS_SUCURSAL,
      }),
      this.control.planActual(negocioId),
    ]);
    return {
      sucursales: sucursales.map(aSucursal),
      maximo: plan.maxSucursales,
      plan: plan.nombre,
    };
  }

  // Nace activa. El cupo del plan se controla dentro de la transacción.
  async crear(
    negocioId: string,
    actorId: string,
    { nombre, direccion, telefono }: CrearSucursalDto,
  ) {
    try {
      return await this.control.conCupo(
        negocioId,
        ['sucursales'],
        async (tx) => {
          const creada = await tx.sucursal.create({
            data: { negocioId, nombre, direccion, telefono },
            select: DATOS_SUCURSAL,
          });
          await abrirStockDeSucursal(tx, negocioId, creada.id);
          await registrarActividad(tx, negocioId, {
            accion: 'sucursal.crear',
            usuarioId: actorId,
            entidadId: creada.id,
            entidad: nombre,
            despues: paraRegistro(creada),
          });
          return aSucursal(creada);
        },
      );
    } catch (error) {
      if (nombreRepetido(error)) throw yaExiste();
      throw error;
    }
  }

  // Cambia solo los datos: el stock y los movimientos se vinculan por id.
  async editar(
    negocioId: string,
    actorId: string,
    id: string,
    dto: EditarSucursalDto,
  ) {
    try {
      return aSucursal(
        await this.prisma
          .deEmpresa(negocioId)
          .$transaction((tx) =>
            this.modificar(
              tx,
              { negocioId, actorId, id, accion: 'sucursal.editar' },
              dto,
            ),
          ),
      );
    } catch (error) {
      if (nombreRepetido(error)) throw yaExiste();
      throw error;
    }
  }

  // Desactivada no se opera, pero sigue en el listado con todo su historial.
  // Las asignaciones de usuarios se conservan: al reactivarla vuelven a entrar.
  // usuariosSinSucursal: cuántos trabajaban solo ahí y quedan sin ninguna.
  async cambiarEstado(
    negocioId: string,
    actorId: string,
    id: string,
    activa: boolean,
  ) {
    const actual = await this.buscar(this.prisma.deEmpresa(negocioId), id);
    // Al reactivarla vuelve a ocupar lugar en el plan. Si quedó fuera del plan
    // tras una baja (HU-01-42), vuelve solo para consulta y no lo ocupa.
    const recursos: Recurso[] =
      activa && !actual.activa && !actual.soloConsulta ? ['sucursales'] : [];
    // conCupo atiende los cambios de a uno, aunque no haga falta cupo: así
    // nunca se desactiva una sucursal que justo pasa a ser la principal.
    return this.control.conCupo(negocioId, recursos, async (tx) => {
      const sucursal = await this.buscar(tx, id);
      if (!activa && sucursal.activa) {
        if (sucursal.esPrincipal) {
          throw new ConflictException(
            'No se puede desactivar la sucursal principal: primero elegí otra como principal',
          );
        }
        await this.exigirSinPendientes(tx, negocioId, id);
      }
      const accion = activa ? 'sucursal.reactivar' : 'sucursal.desactivar';
      const guardada = await this.modificar(
        tx,
        { negocioId, actorId, id, accion },
        { activa },
      );
      const usuariosSinSucursal = activa
        ? 0
        : await tx.usuario.count({
            where: {
              activo: true,
              rol: { esAdministrador: false },
              sucursales: {
                some: { sucursalId: id },
                none: { sucursal: { activa: true } },
              },
            },
          });
      return { ...aSucursal(guardada), usuariosSinSucursal };
    });
  }

  // Siempre hay exactamente una principal, activa y dentro del plan.
  async hacerPrincipal(negocioId: string, actorId: string, id: string) {
    return this.control.conCupo(negocioId, [], async (tx) => {
      const sucursal = await this.buscar(tx, id);
      if (!sucursal.activa) {
        throw new ConflictException(
          'La sucursal principal tiene que estar activa: reactivala primero',
        );
      }
      if (sucursal.soloConsulta) {
        throw new ConflictException(
          'Tu plan no incluye esta sucursal: no puede ser la principal',
        );
      }
      const anterior = await tx.sucursal.findFirst({
        where: { esPrincipal: true },
        select: { nombre: true },
      });
      await tx.sucursal.updateMany({
        where: { esPrincipal: true, id: { not: id } },
        data: { esPrincipal: false },
      });
      const nueva = await tx.sucursal.update({
        where: { id },
        data: { esPrincipal: true },
        select: DATOS_SUCURSAL,
      });
      await registrarActividad(tx, negocioId, {
        accion: 'sucursal.hacer_principal',
        usuarioId: actorId,
        entidadId: id,
        entidad: nueva.nombre,
        antes: { principal: anterior?.nombre },
        despues: { principal: nueva.nombre },
      });
      return aSucursal(nueva);
    });
  }

  // Lo que impide desactivar una sucursal.
  async pendientes(
    tx: Prisma.TransactionClient,
    negocioId: string,
    id: string,
  ): Promise<{
    stock: boolean;
    // En Inventario no se ve: hay que reactivarlos para ajustarlo (HU-02-05).
    soloDeInactivos?: boolean;
    transferencias: boolean;
  }> {
    // Si justo están enviando algo desde o hacia ella, espera a que se guarde. FOR
    // SHARE: lee lo último guardado, no lo que había al empezar la transacción.
    await bloquearFila(tx, 'sucursales', negocioId, id);
    const enTransito = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM transferencias
      WHERE negocio_id = ${negocioId} AND estado = 'EN_TRANSITO'
        AND (origen_id = ${id} OR destino_id = ${id})
      LIMIT 1
      FOR SHARE`;
    // Un stock negativo también es algo por resolver.
    const conStock = await tx.stock.findFirst({
      where: { negocioId, sucursalId: id, cantidad: { not: 0 } },
      orderBy: { producto: { activo: 'desc' } },
      select: { producto: { select: { activo: true } } },
    });
    return {
      stock: conStock !== null,
      soloDeInactivos: conStock?.producto.activo === false,
      transferencias: enTransito.length > 0,
    };
  }

  private async exigirSinPendientes(
    tx: Prisma.TransactionClient,
    negocioId: string,
    id: string,
  ) {
    const { stock, soloDeInactivos, transferencias } = await this.pendientes(
      tx,
      negocioId,
      id,
    );
    const motivos = [
      stock && (soloDeInactivos ? 'stock de productos inactivos' : 'stock'),
      transferencias && 'transferencias pendientes',
    ].filter(Boolean);
    if (!motivos.length) return;
    throw new ConflictException(
      `No se puede desactivar la sucursal: todavía tiene ${motivos.join(' y ')}`,
    );
  }

  // Guarda los datos y deja en el registro de actividad los que cambiaron.
  private async modificar(
    tx: Prisma.TransactionClient,
    {
      negocioId,
      actorId,
      id,
      accion,
    }: { negocioId: string; actorId: string; id: string; accion: Accion },
    data: EditarSucursalDto | { activa: boolean },
  ) {
    await bloquearFila(tx, 'sucursales', negocioId, id);
    const antes = await tx.sucursal.findUniqueOrThrow({
      where: { id },
      select: DATOS_SUCURSAL,
    });
    const despues = await tx.sucursal.update({
      where: { id },
      data,
      select: DATOS_SUCURSAL,
    });
    await registrarActividad(tx, negocioId, {
      accion,
      usuarioId: actorId,
      entidadId: id,
      entidad: antes.nombre,
      antes: paraRegistro(antes),
      despues: paraRegistro(despues),
    });
    return despues;
  }

  // Si no existe o es de otra empresa, responde "No encontrado".
  private buscar(db: Pick<Prisma.TransactionClient, 'sucursal'>, id: string) {
    return db.sucursal.findUniqueOrThrow({
      where: { id },
      select: { activa: true, esPrincipal: true, soloConsulta: true },
    });
  }
}
